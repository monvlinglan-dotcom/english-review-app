import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, BookOpen, ClipboardPaste, Headphones, RefreshCw, Sparkles, Trophy, Zap } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { DuoButton, Flame, ProgressRing, SpeakButton } from "@/components/duo";
import ImportDialog from "@/components/ImportDialog";
import WordText from "@/components/WordText";
import { useDashboard, useDays, useDiscardProgress, useLessonProgress, useSaveSettings, useSettings, useSync } from "@/lib/queries";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const SIZES = [5, 8, 12, 15];
let autoSyncTried = false; // once per app load (StrictMode-safe)

export default function Home() {
  const nav = useNavigate();
  const dash = useDashboard();
  const days = useDays();
  const settings = useSettings();
  const sync = useSync();
  const save = useSaveSettings();
  const [importOpen, setImportOpen] = useState(false);
  const d = dash.isError ? undefined : dash.data;
  const progressQ = useLessonProgress();
  const discard = useDiscardProgress();
  const saved = progressQ.isError ? null : (progressQ.data ?? null);
  const savedTotal = saved ? saved.lesson.cards.length : 0;

  // Auto-sync on the first open of each day.
  useEffect(() => {
    if (!d || autoSyncTried) return;
    autoSyncTried = true;
    if (d.sync_url_set && d.last_sync_date !== d.today) sync.mutate(true);
  }, [d, sync]);

  const total = d ? d.done_today + d.due_count : 0;
  const pct = d && total ? d.done_today / total : d?.today_completed ? 1 : 0;
  const latest = days.isError ? undefined : days.data?.[0];
  const todayDate = d ? new Date(`${d.today}T00:00:00`) : new Date();
  const weekLabels = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(todayDate.getDay() - 6 + i + 7) % 7]);

  const start = () => nav(d && d.due_count === 0 ? `/lesson?extra=1&r=${Date.now()}` : `/lesson?r=${Date.now()}`);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-safe sm:px-6 md:pt-8">
      {/* Top status bar */}
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 md:hidden">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="h-9 w-9 rounded-xl" />
          <span className="font-heading text-xl font-black text-duo-green">口语复盘</span>
        </div>
        <div className="hidden md:block">
          <p className="text-sm font-bold text-duo-muted">{d?.today ?? "今天"}</p>
          <h1 className="font-heading text-3xl font-black">今日复习</h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl px-2 py-1" data-testid="header-streak">
            <Flame className="h-6 w-6 animate-flicker" lit={!!d?.streak} />
            <span className="font-heading text-lg font-black text-duo-orange">{d?.streak ?? 0}</span>
          </div>
          <div className="flex items-center gap-1 rounded-xl px-2 py-1" data-testid="header-xp">
            <Zap className="h-5 w-5 fill-duo-gold text-duo-gold" />
            <span className="font-heading text-lg font-black text-[#E5A500]">{d?.total_xp ?? 0}</span>
          </div>
          <DuoButton
            variant="white"
            size="icon"
            aria-label="同步文档"
            data-testid="home-sync-button"
            disabled={sync.isPending}
            onClick={() => (d?.sync_url_set ? sync.mutate(false) : nav("/settings"))}
          >
            <RefreshCw className={cn("h-5 w-5 text-duo-blue", sync.isPending && "animate-spin")} />
          </DuoButton>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        {/* Hero: today's plan */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-[28px] border-2 border-b-[6px] border-duo-line bg-white p-5 sm:p-7"
          data-testid="today-plan-card"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-duo-green-soft/70" />
          <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
            <ProgressRing value={pct} size={164}>
              <span className="font-heading text-4xl font-black" data-testid="progress-ring-value">
                {d ? (total ? `${d.done_today}/${total}` : d.today_completed ? "✓" : "0") : "–"}
              </span>
              <span className="text-xs font-bold text-duo-muted">今日进度</span>
            </ProgressRing>
            <div className="flex-1 space-y-3">
              <p className="text-sm font-bold uppercase tracking-wider text-duo-green-dark">
                {d?.today_completed ? "今日已打卡 🎉" : "今日复习任务"}
              </p>
              <h2 className="font-heading text-2xl font-black leading-tight sm:text-3xl">
                {d ? (d.due_count > 0 ? `还有 ${d.due_count} 个语块等你复习` : "今天的复习全部完成！") : "加载今日计划…"}
              </h2>
              <div className="flex flex-wrap gap-2 text-sm font-bold">
                <span className="rounded-xl bg-duo-blue-soft px-3 py-1 text-[#0369A1]" data-testid="new-count">
                  新词 {d?.new_count ?? 0}
                </span>
                <span className="rounded-xl bg-[#FFF4D6] px-3 py-1 text-[#9A6700]" data-testid="due-count">
                  到期 {d?.due_count ?? 0}
                </span>
                {!!d?.vocab_due && (
                  <span className="rounded-xl bg-[#FFF8DB] px-3 py-1 text-[#7A5300]" data-testid="vocab-due-count">
                    生词 {d.vocab_due}
                  </span>
                )}
                <span className="rounded-xl bg-duo-green-soft px-3 py-1 text-[#1A5900]" data-testid="done-today-count">
                  已练 {d?.done_today ?? 0}
                </span>
              </div>
            </div>
          </div>

          {saved ? (
            <div className="relative mt-6 space-y-3" data-testid="resume-panel">
              <DuoButton
                variant="orange"
                size="lg"
                className="h-16 w-full text-xl"
                data-testid="resume-review-button"
                onClick={() => nav(`/lesson?resume=1&r=${Date.now()}`)}
              >
                继续上次练习 {saved.done_ids.length}/{savedTotal}
                <ArrowRight className="h-6 w-6" strokeWidth={3} />
              </DuoButton>
              <button
                type="button"
                data-testid="restart-review-button"
                disabled={discard.isPending}
                onClick={() => discard.mutate(undefined, { onSuccess: start })}
                className="w-full text-center text-sm font-extrabold text-duo-muted hover:text-duo-ink"
              >
                放弃进度，重新开始
              </button>
            </div>
          ) : (
            <DuoButton size="lg" className="relative mt-6 h-16 w-full text-xl" data-testid="start-review-button" onClick={start}>
              {d && d.due_count === 0 ? "再练一轮" : "开始今日复习"}
              <ArrowRight className="h-6 w-6" strokeWidth={3} />
            </DuoButton>
          )}
          <div className="relative mt-4 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-duo-muted">每轮题量</span>
            {SIZES.map((n) => (
              <button
                key={n}
                type="button"
                data-testid={`session-size-${n}`}
                disabled={!settings.data || save.isPending}
                onClick={() => settings.data && save.mutate({ sync_url: settings.data.sync_url, session_size: n })}
                className={cn(
                  "h-9 min-w-[44px] rounded-xl border-2 border-b-4 px-3 text-sm font-extrabold transition-[transform,border-width] duration-100 active:translate-y-[2px] active:border-b-2",
                  d?.session_size === n
                    ? "border-duo-blue border-b-duo-blue-dark bg-duo-blue-soft text-[#0369A1]"
                    : "border-duo-line border-b-[#D1D5DB] bg-white text-duo-muted",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </motion.section>

        {/* Bento stats */}
        <div className="grid grid-cols-2 gap-4">
          <section className="col-span-2 rounded-[24px] border-2 border-b-[6px] border-[#FFD8A8] bg-[#FFF5E8] p-5" data-testid="streak-card">
            <div className="flex items-center gap-3">
              <Flame className="h-12 w-12 animate-flicker" lit={!!d?.streak} />
              <div>
                <p className="font-heading text-4xl font-black text-duo-orange" data-testid="streak-value">
                  {d?.streak ?? 0}
                </p>
                <p className="text-sm font-bold text-[#B45F00]">天连续打卡 · 最佳 {d?.best_streak ?? 0} 天</p>
              </div>
            </div>
            <div className="mt-4 flex justify-between">
              {weekLabels.map((w, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <span
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-black",
                      d?.week[i] ? "border-duo-orange-dark bg-duo-orange text-white" : "border-[#FFD8A8] bg-white text-[#FFB866]",
                      i === 6 && "ring-2 ring-duo-orange/30",
                    )}
                  >
                    {d?.week[i] ? "✓" : ""}
                  </span>
                  <span className="text-[11px] font-bold text-[#B45F00]">{i === 6 ? "今" : w}</span>
                </div>
              ))}
            </div>
          </section>
          <Link
            to="/library"
            data-testid="mastered-card"
            className="rounded-[24px] border-2 border-b-[6px] border-[#B8F28B] bg-[#F1FFE6] p-4 transition-transform duration-150 hover:-translate-y-0.5"
          >
            <Trophy className="h-7 w-7 text-duo-green-dark" />
            <p className="mt-2 font-heading text-3xl font-black text-duo-green-dark" data-testid="mastered-count">
              {d?.mastered_count ?? 0}
            </p>
            <p className="text-sm font-bold text-[#2F7C04]">已掌握 / 共 {d?.total_cards ?? 0} 语块</p>
          </Link>
          <Link
            to="/shadowing"
            data-testid="shadowing-card"
            className="rounded-[24px] border-2 border-b-[6px] border-[#A8E3FF] bg-[#EEF9FF] p-4 transition-transform duration-150 hover:-translate-y-0.5"
          >
            <Headphones className="h-7 w-7 text-duo-blue-dark" />
            <p className="mt-2 font-heading text-3xl font-black text-duo-blue-dark">{d?.total_sentences ?? 0}</p>
            <p className="text-sm font-bold text-[#0369A1]">句跟读素材</p>
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Data sources */}
        <section className="rounded-[24px] border-2 border-b-[6px] border-duo-line bg-white p-5" data-testid="sync-card">
          <h3 className="flex items-center gap-2 font-heading text-lg font-black">
            <RefreshCw className="h-5 w-5 text-duo-blue" /> 同步 Google 文档
          </h3>
          <p className="mt-1 text-sm text-duo-muted" data-testid="last-sync-text">
            {d?.sync_url_set
              ? d.last_sync_at
                ? `上次同步：${formatDistanceToNow(new Date(d.last_sync_at), { addSuffix: true, locale: zhCN })} · 每天首次打开自动同步`
                : "已配置同步链接，点击立即同步"
              : "还没配置 Apps Script 链接，先去设置页粘贴吧"}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {d?.sync_url_set ? (
              <DuoButton variant="blue" size="sm" data-testid="sync-now-button" disabled={sync.isPending} onClick={() => sync.mutate(false)}>
                {sync.isPending ? "同步中…" : "同步文档"}
              </DuoButton>
            ) : (
              <Link to="/settings" data-testid="go-settings-link">
                <DuoButton variant="blue" size="sm" tabIndex={-1}>
                  去配置
                </DuoButton>
              </Link>
            )}
            <DuoButton variant="white" size="sm" data-testid="open-import-button" onClick={() => setImportOpen(true)}>
              <ClipboardPaste className="h-4 w-4" /> 手动粘贴导入
            </DuoButton>
          </div>
        </section>

        {/* Latest topic */}
        <section className="rounded-[24px] border-2 border-b-[6px] border-duo-line bg-white p-5" data-testid="latest-topic-card">
          <h3 className="flex items-center gap-2 font-heading text-lg font-black">
            <Sparkles className="h-5 w-5 text-duo-orange" /> 最新复盘
          </h3>
          {latest ? (
            <>
              <p className="mt-1 text-sm font-bold text-duo-muted">{latest.date}</p>
              <p className="mt-1 font-heading text-lg font-extrabold leading-snug" data-testid="latest-topic">
                {latest.topic}
              </p>
              {latest.warmup && (
                <div className="mt-3 flex items-start gap-3 rounded-2xl bg-[#FBFBFA] p-3">
                  <SpeakButton text={latest.warmup} id="warmup" size="sm" testId="warmup-speak-button" />
                  <p className="text-sm text-duo-muted">
                    <span className="font-bold text-duo-ink">明日开场热身：</span>
                    <WordText text={latest.warmup} />
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-duo-muted">还没有复盘内容，导入一天试试吧。</p>
          )}
          <Link to="/library" className="mt-3 inline-flex items-center gap-1 text-sm font-extrabold text-duo-blue" data-testid="go-library-link">
            <BookOpen className="h-4 w-4" /> 查看词库
          </Link>
        </section>
      </div>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
