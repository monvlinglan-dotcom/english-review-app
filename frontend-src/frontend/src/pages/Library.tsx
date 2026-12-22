import { useMemo, useState } from "react";
import { BookOpen, ClipboardPaste, Pencil, Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DuoButton, LevelDots, masteryLabel, SpeakButton } from "@/components/duo";
import { Highlight } from "@/components/Exercises";
import ImportDialog from "@/components/ImportDialog";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCards, useDeleteCard, useDeleteSentence, useQuizzes, useSentences, useToggleVocab, useUpdateCard, useVocab } from "@/lib/queries";
import { MASTERED_LEVEL, type Card, type CardUpdate } from "@/lib/types";
import WordText from "@/components/WordText";

const MASTERY: Record<string, string> = { all: "全部掌握度", new: "新词", learning: "学习中", mastered: "已掌握" };

function FilterSelect({
  value,
  onChange,
  options,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Record<string, string>;
  testId: string;
}) {
  return (
    <Select value={value} onValueChange={(v: string) => onChange(v)}>
      <SelectTrigger className="h-11 min-w-[140px] rounded-2xl border-2 border-duo-line bg-white font-bold" data-testid={testId}>
        <SelectValue>{(v: string) => options[v] ?? v}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([k, label]) => (
          <SelectItem key={k} value={k} data-testid={`${testId}-option-${k}`}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function Library() {
  const cards = useCards();
  const sentences = useSentences();
  const quizzes = useQuizzes();
  const del = useDeleteCard();
  const delSentence = useDeleteSentence();
  const [q, setQ] = useState("");
  const [date, setDate] = useState("all");
  const [topic, setTopic] = useState("all");
  const [mastery, setMastery] = useState("all");
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Card | null>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);

  const all = cards.isError ? [] : (cards.data ?? []);
  const dates = useMemo(() => ({ all: "全部日期", ...Object.fromEntries([...new Set(all.map((c) => c.date))].sort().reverse().map((d) => [d, d])) }), [all]);
  const topics = useMemo(() => ({ all: "全部主题", ...Object.fromEntries([...new Set(all.map((c) => c.topic).filter(Boolean))].map((t) => [t, t])) }), [all]);

  const filtered = all.filter((c) => {
    if (date !== "all" && c.date !== date) return false;
    if (topic !== "all" && c.topic !== topic) return false;
    if (mastery === "new" && c.review_count !== 0) return false;
    if (mastery === "learning" && (c.review_count === 0 || c.level >= MASTERED_LEVEL)) return false;
    if (mastery === "mastered" && c.level < MASTERED_LEVEL) return false;
    const s = q.trim().toLowerCase();
    if (s && ![c.chunk, c.meaning, c.example, c.original].some((f) => f.toLowerCase().includes(s))) return false;
    return true;
  });

  const sents = sentences.isError ? [] : (sentences.data ?? []);
  const qz = quizzes.isError ? [] : (quizzes.data ?? []);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-safe sm:px-6 md:pt-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-heading text-3xl font-black">
            <BookOpen className="h-8 w-8 text-duo-green" /> 词库管理
          </h1>
          <p className="mt-1 text-sm font-semibold text-duo-muted">
            共 {all.length} 个语块 · {sents.length} 句跟读 · {qz.length} 道造句题
          </p>
        </div>
        <DuoButton variant="green" size="md" data-testid="library-import-button" onClick={() => setImportOpen(true)}>
          <ClipboardPaste className="h-5 w-5" /> 手动导入
        </DuoButton>
      </header>

      <Tabs defaultValue="cards">
        <TabsList className="mb-4 h-auto rounded-2xl border-2 border-duo-line bg-white p-1" data-testid="library-tabs">
          <TabsTrigger value="cards" className="rounded-xl px-4 py-2 font-bold data-[selected]:bg-duo-blue-soft" data-testid="tab-cards">
            语块
          </TabsTrigger>
          <TabsTrigger value="sentences" className="rounded-xl px-4 py-2 font-bold data-[selected]:bg-duo-blue-soft" data-testid="tab-sentences">
            跟读句
          </TabsTrigger>
          <TabsTrigger value="quizzes" className="rounded-xl px-4 py-2 font-bold data-[selected]:bg-duo-blue-soft" data-testid="tab-quizzes">
            造句题
          </TabsTrigger>
          <TabsTrigger value="vocab" className="rounded-xl px-4 py-2 font-bold data-[selected]:bg-duo-blue-soft" data-testid="tab-vocab">
            我的生词本
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cards">
          <div className="mb-4 flex flex-col gap-3 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-duo-muted" />
              <Input
                data-testid="library-search-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索语块、释义或例句"
                className="h-11 rounded-2xl border-2 border-duo-line bg-white pl-11 text-base"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <FilterSelect value={date} onChange={setDate} options={dates} testId="filter-date" />
              <FilterSelect value={topic} onChange={setTopic} options={topics} testId="filter-topic" />
              <FilterSelect value={mastery} onChange={setMastery} options={MASTERY} testId="filter-mastery" />
            </div>
          </div>

          {cards.isPending && <div className="h-40 animate-pulse rounded-3xl bg-white" />}
          {!cards.isPending && filtered.length === 0 && (
            <div className="rounded-3xl border-2 border-dashed border-duo-line bg-white p-8 text-center text-duo-muted" data-testid="library-empty">
              没有符合条件的语块
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {filtered.map((c) => {
              const m = masteryLabel(c.level, c.review_count);
              return (
                <article key={c.id} className="flex flex-col rounded-[22px] border-2 border-b-[5px] border-duo-line bg-white p-4" data-testid={`card-item-${c.id}`}>
                  <div className="flex items-start gap-3">
                    <SpeakButton text={c.chunk} id={`lib-${c.id}`} size="sm" testId={`card-speak-${c.id}`} />
                    <div className="min-w-0 flex-1">
                      <p className="font-heading text-lg font-black leading-tight" data-testid={`card-chunk-${c.id}`}>
                        {c.chunk}
                      </p>
                      <p className="text-sm font-semibold text-duo-muted">{c.meaning}</p>
                    </div>
                    <span className={cn("shrink-0 rounded-lg px-2 py-0.5 text-xs font-black", m.cls)} data-testid={`card-mastery-${c.id}`}>
                      {m.label}
                    </span>
                  </div>
                  {c.example && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl bg-[#FBFBFA] p-2.5 text-[15px] leading-relaxed" data-testid={`card-example-${c.id}`}>
                      <Highlight text={c.example} chunk={c.chunk} className="flex-1" />
                      <SpeakButton text={c.example} id={`ex-${c.id}`} size="sm" testId={`card-example-speak-${c.id}`} />
                    </div>
                  )}
                  {c.original && <p className="mt-2 text-xs text-duo-muted line-through decoration-duo-red/40">原话：{c.original}</p>}
                  <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs font-bold text-duo-muted">
                    <LevelDots level={c.level} />
                    <span data-testid={`card-next-${c.id}`}>下次 {c.next_review_date}</span>
                    {c.error_count > 0 && <span className="text-duo-red">错 {c.error_count} 次</span>}
                    <span className="truncate">{c.date}</span>
                    <div className="ml-auto flex gap-1">
                      <button type="button" aria-label="编辑" data-testid={`card-edit-${c.id}`} onClick={() => setEditing(c)} className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-black/5">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="删除" data-testid={`card-delete-${c.id}`} onClick={() => setDeleting(c)} className="flex h-9 w-9 items-center justify-center rounded-xl text-duo-red hover:bg-duo-red-soft">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="sentences">
          <div className="space-y-2">
            {sents.map((s) => (
              <div key={s.id} className="flex items-start gap-3 rounded-2xl border-2 border-duo-line bg-white p-3" data-testid={`lib-sentence-${s.id}`}>
                <SpeakButton text={s.text} id={`ls-${s.id}`} size="sm" testId={`lib-sentence-speak-${s.id}`} />
                <div className="flex-1">
                  <p className="font-semibold">
                    <WordText text={s.text} />
                  </p>
                  <p className="text-xs font-bold text-duo-muted">
                    {s.date} · 流畅 {s.fluent_count}/{s.practice_count}
                  </p>
                </div>
                <button type="button" aria-label="删除句子" data-testid={`lib-sentence-delete-${s.id}`} onClick={() => delSentence.mutate(s.id)} className="flex h-9 w-9 items-center justify-center rounded-xl text-duo-red hover:bg-duo-red-soft">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            {!sents.length && <p className="text-duo-muted">暂无跟读句</p>}
          </div>
        </TabsContent>

        <TabsContent value="quizzes">
          <div className="space-y-2">
            {qz.map((z) => (
              <div key={z.id} className="rounded-2xl border-2 border-duo-line bg-white p-4" data-testid={`lib-quiz-${z.id}`}>
                <p className="font-semibold">{z.prompt}</p>
                <p className="mt-1 text-sm font-bold text-[#7A5300]">目标语块：{z.target}</p>
                <p className="text-xs text-duo-muted">{z.date}</p>
              </div>
            ))}
            {!qz.length && <p className="text-duo-muted">暂无造句题</p>}
          </div>
        </TabsContent>

        <TabsContent value="vocab">
          <VocabList />
        </TabsContent>
      </Tabs>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      {editing && <EditDialog card={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`删除「${deleting?.chunk ?? ""}」？`}
        description="该语块的学习进度也会一并删除，此操作无法撤销。"
        confirmLabel="删除"
        testId="delete-card-dialog"
        onConfirm={() => deleting && del.mutate(deleting.id)}
      />
    </div>
  );
}

function EditDialog({ card, onClose }: { card: Card; onClose: () => void }) {
  const [form, setForm] = useState<CardUpdate>({
    chunk: card.chunk,
    meaning: card.meaning,
    example: card.example,
    original: card.original,
    topic: card.topic,
  });
  const upd = useUpdateCard();
  const field = (k: keyof CardUpdate, label: string, multiline = false) => (
    <div className="space-y-1.5">
      <Label className="font-bold">{label}</Label>
      {multiline ? (
        <Textarea
          data-testid={`edit-${k}`}
          value={form[k]}
          onChange={(e) => setForm({ ...form, [k]: e.target.value })}
          className="rounded-xl border-2 border-duo-line"
          rows={2}
        />
      ) : (
        <Input data-testid={`edit-${k}`} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="h-11 rounded-xl border-2 border-duo-line" />
      )}
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl border-2 border-duo-line sm:max-w-lg" data-testid="edit-card-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-black">编辑语块</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {field("chunk", "核心语块（英文）")}
          {field("meaning", "中文释义")}
          {field("example", "地道例句", true)}
          {field("original", "我的原话", true)}
          {field("topic", "主题")}
        </div>
        <div className="mt-2 flex justify-end gap-3">
          <DuoButton variant="white" size="sm" onClick={onClose} data-testid="edit-cancel-button">
            取消
          </DuoButton>
          <DuoButton
            size="sm"
            data-testid="edit-save-button"
            disabled={!form.chunk.trim() || upd.isPending}
            onClick={() => upd.mutate({ id: card.id, body: form }, { onSuccess: onClose })}
          >
            保存
          </DuoButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VocabList() {
  const vocab = useVocab();
  const toggle = useToggleVocab();
  const items = vocab.isError ? [] : (vocab.data ?? []);
  if (vocab.isPending) return <div className="h-32 animate-pulse rounded-3xl bg-white" />;
  if (!items.length)
    return (
      <div className="rounded-3xl border-2 border-dashed border-duo-line bg-white p-8 text-center text-duo-muted" data-testid="vocab-empty">
        生词本还是空的。在跟读清单或例句里点击任意单词，就能查义并加入生词本。
      </div>
    );
  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="vocab-list">
      {items.map((v) => (
        <article key={v.word} className="flex flex-col rounded-[22px] border-2 border-b-[5px] border-duo-line bg-white p-4" data-testid={`vocab-item-${v.word}`}>
          <div className="flex items-start gap-3">
            <SpeakButton text={v.word} id={`vocab-${v.word}`} size="sm" testId={`vocab-speak-${v.word}`} />
            <div className="min-w-0 flex-1">
              <p className="font-heading text-xl font-black leading-tight">{v.word}</p>
              {v.phonetic && <p className="font-mono text-sm text-duo-muted">美 {v.phonetic}</p>}
            </div>
            <button
              type="button"
              aria-label="移出生词本"
              data-testid={`vocab-remove-${v.word}`}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ item: { word: v.word, phonetic: v.phonetic, meaning: v.meaning, source_sentence: v.source_sentence }, remove: true })}
              className="flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 text-xs font-bold text-duo-red hover:bg-duo-red-soft"
            >
              <Trash2 className="h-4 w-4" /> 移出
            </button>
          </div>
          <p className="mt-2 text-[15px] font-semibold" data-testid={`vocab-meaning-${v.word}`}>
            {v.meaning || "暂无释义"}
          </p>
          {v.source_sentence && (
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-[#FBFBFA] p-2.5 text-sm leading-relaxed text-duo-muted" data-testid={`vocab-source-${v.word}`}>
              <span className="shrink-0 font-bold text-duo-ink">来源</span>
              <WordText text={v.source_sentence} chunk={v.word} className="flex-1" />
              <SpeakButton text={v.source_sentence} id={`vsrc-${v.word}`} size="sm" testId={`vocab-source-speak-${v.word}`} />
            </div>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs font-bold text-duo-muted">
            <LevelDots level={v.level} />
            <span data-testid={`vocab-next-${v.word}`}>{v.review_count === 0 ? "今日必练" : `下次 ${v.next_review_date ?? "今天"}`}</span>
            {v.error_count > 0 && <span className="text-duo-red">错 {v.error_count} 次</span>}
            <span className="ml-auto">{v.added_at.slice(0, 10)} 加入</span>
          </div>
        </article>
      ))}
    </div>
  );
}
