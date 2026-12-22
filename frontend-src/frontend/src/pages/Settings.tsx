import { useRef, useState, type ReactNode } from "react";
import { Check, Copy, Database, Download, Link2, Mic2, RefreshCw, Settings as SettingsIcon, Upload } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale";
import { DuoButton, SpeedToggle } from "@/components/duo";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchBackup, useRestore, useSaveSettings, useSettings, useSync } from "@/lib/queries";
import { setVoice, speak, useSpeech } from "@/lib/speech";
import { useSyncStatus, type SyncMode } from "@/lib/gas";
import type { Backup, Settings } from "@/lib/types";

const APPS_SCRIPT = `/**
 * 口语复盘 · Google Apps Script（一个链接同时提供：复盘原文 + 学习进度 + 生词本）
 * 1. 打开你的复盘 Google 文档 → 扩展程序 → Apps Script，粘贴全部代码（独立脚本请填 DOC_ID）
 * 2. 部署 → 新建部署 → 类型「Web 应用」；执行身份：我；谁可以访问：任何人
 * 3. 复制 Web 应用 URL，粘贴到本应用「设置」→ 保存。之后修改代码需「管理部署 → 编辑 → 新版本」
 * 首次调用会自动在你的云端硬盘创建表格「口语复盘 · 学习数据」（progress / vocab 两张表）
 */
var DOC_ID = ''; // 独立脚本时填写文档 ID；绑定在文档里则留空
var VOCAB_COLS = ['word', 'meaning', 'example', 'mastery', 'nextReview', 'phonetic', 'addedAt', 'errorCount',
  'reviewCount', 'correctCount', 'lastReviewedAt', 'lastReviewedDate', 'lastWrongDate', 'updatedAt'];
var CHUNK = 40000; // 单元格上限 50000 字符，进度 JSON 分段存储

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action === 'getState') return json_(getState_());
  return ContentService.createTextOutput(docText_()).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents); // 前端以 text/plain 发送 JSON，避免 CORS 预检
    if (body.action === 'saveProgress') saveProgress_(body.progress);
    else if (body.action === 'upsertVocab') upsertVocab_(body.item);
    else if (body.action === 'deleteVocab') deleteVocab_(body.word || (body.item && body.item.word));
    else return json_({ ok: false, error: 'unknown action: ' + body.action });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 复盘原文：标题样式转成 # / ## 输出 ---------- */
function docText_() {
  var doc = DOC_ID ? DocumentApp.openById(DOC_ID) : DocumentApp.getActiveDocument();
  var body = doc.getBody(), H = DocumentApp.ParagraphHeading, T = DocumentApp.ElementType, out = [];
  for (var i = 0; i < body.getNumChildren(); i++) {
    var el = body.getChild(i), type = el.getType(), text = '';
    if (type === T.PARAGRAPH) {
      var p = el.asParagraph(), h = p.getHeading();
      text = p.getText();
      if (h === H.TITLE || h === H.HEADING1) text = '# ' + text;
      else if (h === H.HEADING2) text = '## ' + text;
      else if (h === H.HEADING3 || h === H.HEADING4) text = '### ' + text;
    } else if (type === T.LIST_ITEM) {
      var li = el.asListItem();
      text = new Array(li.getNestingLevel() + 1).join('  ') + '- ' + li.getText();
    } else if (type === T.TABLE) {
      text = el.asTable().getText();
    }
    out.push(text);
  }
  return out.join('\\n');
}

/* ---------- 数据表 ---------- */
function book_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (err) {} }
  var ss = SpreadsheetApp.create('口语复盘 · 学习数据');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}
function sheet_(name, header) {
  var ss = book_(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange('A:Z').setNumberFormat('@'); // 纯文本，防止日期被自动转换
    if (header) sh.appendRow(header);
  }
  return sh;
}
function cell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return v === '' ? null : v;
}

function getState_() {
  var ps = sheet_('progress'), n = ps.getLastRow(), progress = null;
  if (n > 0) {
    var raw = ps.getRange(1, 1, n, 1).getValues().map(function (r) { return r[0]; }).join('');
    if (raw) progress = JSON.parse(raw);
  }
  var vs = sheet_('vocab', VOCAB_COLS), rows = vs.getLastRow() > 1 ? vs.getRange(2, 1, vs.getLastRow() - 1, VOCAB_COLS.length).getValues() : [];
  var vocab = rows.filter(function (r) { return r[0]; }).map(function (r) {
    var o = {};
    VOCAB_COLS.forEach(function (k, i) { o[k] = cell_(r[i]); });
    ['mastery', 'errorCount', 'reviewCount', 'correctCount'].forEach(function (k) { o[k] = Number(o[k]) || 0; });
    return o;
  });
  return { ok: true, progress: progress, vocab: vocab };
}

function saveProgress_(progress) {
  var ps = sheet_('progress'), raw = JSON.stringify(progress || {}), parts = [];
  for (var i = 0; i < raw.length; i += CHUNK) parts.push([raw.slice(i, i + CHUNK)]);
  ps.clear();
  ps.getRange(1, 1, parts.length, 1).setNumberFormat('@').setValues(parts);
}

function rowOf_(sh, word) {
  var n = sh.getLastRow();
  if (n < 2) return -1;
  var words = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < words.length; i++) if (String(words[i][0]).toLowerCase() === String(word).toLowerCase()) return i + 2;
  return -1;
}
function upsertVocab_(item) {
  if (!item || !item.word) throw new Error('missing word');
  var vs = sheet_('vocab', VOCAB_COLS);
  var values = [VOCAB_COLS.map(function (k) { return item[k] === undefined || item[k] === null ? '' : String(item[k]); })];
  var row = rowOf_(vs, item.word);
  if (row < 0) row = vs.getLastRow() + 1;
  vs.getRange(row, 1, 1, VOCAB_COLS.length).setNumberFormat('@').setValues(values);
}
function deleteVocab_(word) {
  var vs = sheet_('vocab', VOCAB_COLS), row = rowOf_(vs, word);
  if (row > 0) vs.deleteRow(row);
}`;

function Section({ icon, title, children, testId }: { icon: ReactNode; title: string; children: ReactNode; testId: string }) {
  return (
    <section className="rounded-[24px] border-2 border-b-[6px] border-duo-line bg-white p-5 sm:p-6" data-testid={testId}>
      <h2 className="mb-4 flex items-center gap-2 font-heading text-xl font-black">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const settings = useSettings();
  return (
    <div className="mx-auto max-w-3xl px-4 pt-safe sm:px-6 md:pt-8">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-black">
          <SettingsIcon className="h-8 w-8 text-duo-muted" /> 设置
        </h1>
      </header>
      <div className="space-y-5">
        {settings.data && !settings.isError ? <SyncSection s={settings.data} /> : <div className="h-48 animate-pulse rounded-3xl bg-white" />}
        <VoiceSection />
        {settings.data && !settings.isError && <SessionSection s={settings.data} />}
        <BackupSection />
      </div>
    </div>
  );
}

function SyncSection({ s }: { s: Settings }) {
  const [url, setUrl] = useState(s.sync_url);
  const [copied, setCopied] = useState(false);
  const save = useSaveSettings();
  const sync = useSync();
  const dirty = url.trim() !== s.sync_url;
  return (
    <Section icon={<Link2 className="h-6 w-6 text-duo-blue" />} title="Google Apps Script 云端同步" testId="settings-sync-section">
      <p className="mb-3 text-sm text-duo-muted">
        粘贴 Apps Script Web 应用链接（GAS_URL）。同一个链接同时负责：每日复盘原文（每天首次打开自动拉取，只增量新增）、复习进度与续练状态、我的生词本。所有改动先存本机，再自动上传；网络不通时自动切换为本地模式，不影响使用。
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          data-testid="sync-url-input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://script.google.com/macros/s/.../exec"
          className="h-12 flex-1 rounded-2xl border-2 border-duo-line font-mono text-sm"
        />
        <DuoButton
          variant="blue"
          size="md"
          data-testid="save-sync-url-button"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ sync_url: url.trim(), session_size: s.session_size }, { onSuccess: () => toast.success(url.trim() ? "链接已保存，已与云端合并" : "已切换为本地模式") })}
        >
          保存
        </DuoButton>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <DuoButton size="md" data-testid="settings-sync-button" disabled={!s.sync_url || dirty || sync.isPending} onClick={() => sync.mutate(false)}>
          <RefreshCw className={sync.isPending ? "h-5 w-5 animate-spin" : "h-5 w-5"} />
          {sync.isPending ? "同步中…" : "立即同步"}
        </DuoButton>
        <span className="text-sm font-semibold text-duo-muted" data-testid="settings-last-sync">
          {s.last_sync_at ? `上次同步 ${formatDistanceToNow(new Date(s.last_sync_at), { addSuffix: true, locale: zhCN })}` : "尚未同步"}
        </span>
      </div>
      <CloudStatus />
      {s.last_sync_error && (
        <p className="mt-3 rounded-xl bg-duo-red-soft p-3 text-sm font-semibold text-[#A31616]" data-testid="sync-error">
          上次同步失败：{s.last_sync_error}
        </p>
      )}

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <p className="font-heading font-extrabold">Apps Script 示例代码</p>
          <DuoButton
            variant="white"
            size="sm"
            data-testid="copy-script-button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(APPS_SCRIPT);
                setCopied(true);
                toast.success("代码已复制");
                window.setTimeout(() => setCopied(false), 2000);
              } catch {
                toast.error("复制失败，请长按手动选择");
              }
            }}
          >
            {copied ? <Check className="h-4 w-4 text-duo-green" /> : <Copy className="h-4 w-4" />}
            {copied ? "已复制" : "复制代码"}
          </DuoButton>
        </div>
        <pre className="max-h-72 overflow-auto rounded-2xl bg-[#1F2430] p-4 font-mono text-[12px] leading-relaxed text-[#D7DCE5]" data-testid="apps-script-code">
          {APPS_SCRIPT}
        </pre>
        <p className="mt-2 text-xs text-duo-muted">
          支持 getState / saveProgress / upsertVocab / deleteVocab，进度和生词存在自动创建的 Google 表格里；不带 action 的 GET 仍返回文档原文（标题样式转为 # / ##，纯文本也能识别）。
        </p>
      </div>
    </Section>
  );
}

function CloudStatus() {
  const st = useSyncStatus();
  const text: Record<SyncMode, string> = {
    local: "本地模式：未配置链接，数据只保存在这台设备的浏览器里",
    offline: `离线模式：暂时连不上 Apps Script，已使用本地数据${st.message ? `（${st.message}）` : ""}，恢复后自动补传`,
    syncing: "正在与 Apps Script 同步…",
    online: st.pending ? "已连接 · 有改动正在上传" : "已连接 · 进度与生词本已云端同步",
  };
  return (
    <p
      className="mt-3 rounded-xl border-2 border-duo-line bg-[#FBFBFA] p-3 text-sm font-semibold"
      data-testid="cloud-sync-status"
      data-mode={st.mode}
    >
      {text[st.mode]}
      {st.lastSyncedAt && st.mode !== "local" && (
        <span className="ml-1 text-duo-muted">· 上次云端同步 {formatDistanceToNow(new Date(st.lastSyncedAt), { addSuffix: true, locale: zhCN })}</span>
      )}
    </p>
  );
}

function VoiceSection() {
  const { voices, voice, supported } = useSpeech();
  const label = (uri: string) => {
    const v = voices.find((x) => x.voiceURI === uri);
    return v ? `${v.name} · ${v.lang}` : "自动选择";
  };
  return (
    <Section icon={<Mic2 className="h-6 w-6 text-duo-green" />} title="内置美音发声" testId="settings-voice-section">
      {!supported ? (
        <p className="text-sm font-semibold text-duo-red">当前浏览器不支持语音合成，请使用 Safari / Chrome / Edge。</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-duo-muted">
            使用浏览器原生语音，无需任何 API Key。已按自然度自动排序（Natural / Neural / Google US English / Samantha / Ava / Jenny / Aria 优先）。
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Select value={voice?.voiceURI ?? ""} onValueChange={(v: string) => setVoice(v)}>
              <SelectTrigger className="h-12 flex-1 rounded-2xl border-2 border-duo-line font-bold" data-testid="voice-select">
                <SelectValue>{(v: string) => (v ? label(v) : voices.length ? "自动选择" : "正在加载语音…")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {voices.map((v, i) => (
                  <SelectItem key={v.voiceURI} value={v.voiceURI} data-testid={`voice-option-${i}`}>
                    {i === 0 ? "⭐ " : ""}
                    {v.name} · {v.lang}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DuoButton
              variant="blue"
              size="md"
              data-testid="voice-preview-button"
              onClick={() => speak("Hey! Thanks to our long-standing partnership, we can negotiate better pricing.", { id: "preview" })}
            >
              试听
            </DuoButton>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm font-bold text-duo-muted">默认语速</span>
            <SpeedToggle />
          </div>
          <p className="mt-3 rounded-xl bg-duo-blue-soft p-3 text-xs font-semibold leading-relaxed text-[#0369A1]">
            iPhone 小贴士：若点击朗读没有声音，请关闭侧边静音开关并调高音量；在「设置 → 辅助功能 → 朗读内容 → 声音 → 英语」中下载 Ava / Samantha（增强版）可获得更自然的美音。共检测到 {voices.length} 个英语语音。
          </p>
        </>
      )}
    </Section>
  );
}

function SessionSection({ s }: { s: Settings }) {
  const save = useSaveSettings();
  const opts = [5, 6, 8, 10, 12, 15, 20];
  return (
    <Section icon={<RefreshCw className="h-6 w-6 text-duo-orange" />} title="每轮题量" testId="settings-session-section">
      <p className="mb-3 text-sm text-duo-muted">每轮复习抽取的语块数量（默认 8，答错的题会在末尾重出，不占题量）。</p>
      <Select value={String(s.session_size)} onValueChange={(v: string) => save.mutate({ sync_url: s.sync_url, session_size: Number(v) }, { onSuccess: () => toast.success(`每轮 ${v} 题`) })}>
        <SelectTrigger className="h-12 w-48 rounded-2xl border-2 border-duo-line font-bold" data-testid="session-size-select">
          <SelectValue>{(v: string) => `每轮 ${v} 题`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {opts.map((n) => (
            <SelectItem key={n} value={String(n)} data-testid={`session-size-option-${n}`}>
              每轮 {n} 题
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Section>
  );
}

function BackupSection() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const restore = useRestore();
  const exportJson = async () => {
    try {
      const data = await fetchBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `口语复盘备份-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`已导出 ${data.cards.length} 个语块`);
    } catch {
      toast.error("导出失败，请稍后再试");
    }
  };
  return (
    <Section icon={<Database className="h-6 w-6 text-[#9B4DCA]" />} title="数据备份" testId="settings-backup-section">
      <p className="mb-4 text-sm text-duo-muted">学习数据保存在本机，并同步到你的 Apps Script 表格。你也可以导出 JSON 文件自行备份。</p>
      <div className="flex flex-wrap gap-3">
        <DuoButton variant="white" size="md" data-testid="export-json-button" onClick={exportJson}>
          <Download className="h-5 w-5" /> 导出 JSON
        </DuoButton>
        <DuoButton variant="white" size="md" data-testid="import-json-button" onClick={() => fileRef.current?.click()}>
          <Upload className="h-5 w-5" /> 从备份恢复
        </DuoButton>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          data-testid="import-json-file-input"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              const data = JSON.parse(await f.text()) as Backup;
              if (!Array.isArray(data.cards)) throw new Error("bad");
              setPending(data);
            } catch {
              toast.error("不是有效的备份文件");
            }
          }}
        />
      </div>
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title="用备份覆盖当前数据？"
        description={`备份包含 ${pending?.cards.length ?? 0} 个语块。恢复后当前词库、进度和连胜会被备份内容替换。`}
        confirmLabel="恢复"
        testId="restore-dialog"
        onConfirm={() => pending && restore.mutate(pending)}
      />
    </Section>
  );
}
