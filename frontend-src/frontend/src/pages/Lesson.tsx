import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Clock, Flag, Target, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { answerCard, buildLesson, completeRound, getProgress, saveProgress as saveLocalProgress } from "@/lib/localdb";
import { upsertVocab } from "@/lib/gas";
import type { Card, CompleteResult, Lesson, LessonProgress, LessonProgressSave } from "@/lib/types";
import { buildQueue, QTYPE_LABEL, retryQuestion, type Question } from "@/lib/lesson";
import { sfx } from "@/lib/sfx";
import { stop } from "@/lib/speech";
import { cn } from "@/lib/utils";
import { DuoButton, Flame, SpeakButton } from "@/components/duo";
import { ClozeExercise, Highlight, MeaningExercise, OutputExercise, ShadowExercise, WordBankExercise } from "@/components/Exercises";
import Confetti from "@/components/Confetti";
import ConfirmDialog from "@/components/ConfirmDialog";

const PRAISE = ["太棒了！", "非常地道！", "Nice job!", "完美！", "说得像本地人！", "Awesome!"];
const COMFORT = ["差一点点！", "没关系，再来一次", "记住这个地道说法"];
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];

export default function LessonPage() {
  const [params] = useSearchParams();
  const extra = params.get("extra") === "1";
  const round = params.get("r") ?? "0";
  const resume = params.get("resume") === "1";
  const saved = useQuery({
    queryKey: ["lesson-progress-run", round],
    queryFn: getProgress,
    enabled: resume,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const fresh = !resume || (saved.isSuccess && !saved.data) || saved.isError;
  const q = useQuery({
    queryKey: ["lesson", extra, round],
    queryFn: () => buildLesson(extra),
    enabled: fresh,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  if (resume && saved.data) return <LessonRunner key={`resume-${round}`} lesson={saved.data.lesson} saved={saved.data} />;

  if (q.isPending || q.isError || q.data.cards.length === 0) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-duo-cream px-6 text-center" data-testid="lesson-empty">
        {q.isPending ? (
          <>
            <div className="h-14 w-14 animate-spin rounded-full border-[6px] border-duo-green-soft border-t-duo-green" />
            <p className="font-heading text-lg font-black text-duo-muted">正在准备今日关卡…</p>
          </>
        ) : (
          <>
            <p className="font-heading text-2xl font-black">{q.isError ? "暂时连不上服务器" : "词库还是空的"}</p>
            <p className="text-duo-muted">{q.isError ? "请检查网络后重试" : "先导入一天的复盘内容，再开始闯关吧"}</p>
            <Link to={q.isError ? "/" : "/library"} data-testid="lesson-empty-back">
              <DuoButton tabIndex={-1}>{q.isError ? "返回首页" : "去导入"}</DuoButton>
            </Link>
          </>
        )}
      </div>
    );
  }
  return <LessonRunner key={`${extra}-${round}`} lesson={q.data} />;
}

interface Feedback {
  q: Question;
  correct: boolean;
  given?: string;
  title: string;
}

function LessonRunner({ lesson, saved }: { lesson: Lesson; saved?: LessonProgress }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [queue, setQueue] = useState<Question[]>(() =>
    saved ? (saved.queue as unknown as Question[]) : buildQueue(lesson.cards, lesson.pool, lesson.quizzes),
  );
  const [idx, setIdx] = useState(saved?.idx ?? 0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [wrongIds, setWrongIds] = useState<Set<string>>(() => new Set(saved?.wrong_ids ?? []));
  const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set(saved?.done_ids ?? []));
  const [combo, setCombo] = useState(saved?.combo ?? 0);
  const [quitOpen, setQuitOpen] = useState(false);
  const [result, setResult] = useState<CompleteResult | null>(null);
  const startedAt = useRef(Date.now() - (saved?.elapsed_sec ?? 0) * 1000);
  const total = lesson.cards.length;
  const current = queue[idx];

  const answer = useMutation({
    mutationFn: async (b: { card_id: string; correct: boolean }): Promise<Card> => {
      const r = await answerCard(b.card_id, b.correct, lesson.extra);
      if (r.vocab) upsertVocab(r.vocab); // 生词 mastery / nextReview → GAS
      return r.card;
    },
    retry: 2,
    onError: () => toast.error("这题的进度没保存上，请检查网络"),
  });
  // Cloud snapshot of the round after every answer → 退出续练 on any device.
  const saveProgress = useMutation({
    mutationFn: (b: Omit<LessonProgressSave, "lesson" | "tz">) => saveLocalProgress({ ...b, lesson }),
    retry: 1,
  });
  const complete = useMutation({
    mutationFn: (b: { correct: number; total: number; duration_sec: number }): Promise<CompleteResult> => completeRound(b),
    onSuccess: (r) => {
      sfx.fanfare();
      setResult(r);
      for (const k of ["dashboard", "cards", "vocab", "lesson-progress"]) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: () => toast.error("结算失败，请检查网络后再点「继续」重试"),
  });

  const submit = (correct: boolean, given?: string) => {
    stop();
    const id = current.card.id;
    const nextDone = correct ? new Set(doneIds).add(id) : doneIds;
    const nextWrong = correct ? wrongIds : new Set(wrongIds).add(id);
    const nextQueue = correct ? queue : [...queue, retryQuestion(current, lesson.pool, lesson.quizzes)];
    const nextCombo = correct ? combo + 1 : 0;
    if (correct) sfx.correct();
    else sfx.wrong();
    setDoneIds(nextDone);
    setWrongIds(nextWrong);
    setQueue(nextQueue);
    setCombo(nextCombo);
    setFeedback({ q: current, correct, given, title: correct ? pick(PRAISE) : pick(COMFORT) });
    answer.mutate({ card_id: id, correct });
    saveProgress.mutate({
      queue: nextQueue as unknown as Record<string, unknown>[],
      idx: idx + 1,
      done_ids: [...nextDone],
      wrong_ids: [...nextWrong],
      combo: nextCombo,
      elapsed_sec: Math.round((Date.now() - startedAt.current) / 1000),
    });
  };

  const next = () => {
    stop();
    if (idx + 1 < queue.length) {
      setFeedback(null);
      setIdx(idx + 1);
    } else {
      complete.mutate({
        correct: total - wrongIds.size,
        total,
        duration_sec: Math.round((Date.now() - startedAt.current) / 1000),
      });
    }
  };

  const progress = doneIds.size / total;
  const accuracy = total ? Math.round(((total - wrongIds.size) / total) * 100) : 0;
  const secs = Math.round((Date.now() - startedAt.current) / 1000);

  const Exercise = useMemo(
    () =>
      ({ cloze: ClozeExercise, wordbank: WordBankExercise, shadow: ShadowExercise, output: OutputExercise, meaning: MeaningExercise })[
        current?.type ?? "output"
      ],
    [current?.type],
  );

  if (result) {
    return (
      <div className="flex min-h-dvh flex-col bg-duo-cream" data-testid="lesson-complete">
        <Confetti />
        <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-6 pt-safe text-center">
          <motion.div initial={{ scale: 0.4, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", damping: 10, stiffness: 160 }}>
            <div className="relative">
              <Flame className="h-36 w-36 drop-shadow-[0_8px_0_rgba(224,123,0,0.25)]" />
              <span className="absolute inset-x-0 bottom-4 font-heading text-4xl font-black text-white drop-shadow" data-testid="complete-streak">
                {result.streak}
              </span>
            </div>
          </motion.div>
          <h1 className="mt-4 font-heading text-3xl font-black text-duo-orange sm:text-4xl">
            {result.streak_extended ? `连胜 ${result.streak} 天！` : "加练完成！"}
          </h1>
          <p className="mt-2 font-bold text-duo-muted">{lesson.extra ? "额外练习不会打乱复习排期" : "今日复习完成，明天见 👋"}</p>

          <div className="mt-8 grid w-full grid-cols-3 gap-3">
            {[
              { label: "获得经验", value: `+${result.xp}`, icon: Zap, border: "border-duo-gold", bg: "bg-duo-gold", text: "text-[#B58100]", id: "complete-xp" },
              { label: "正确率", value: `${accuracy}%`, icon: Target, border: "border-duo-green", bg: "bg-duo-green", text: "text-duo-green-dark", id: "complete-accuracy" },
              {
                label: "用时",
                value: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
                icon: Clock,
                border: "border-duo-blue",
                bg: "bg-duo-blue",
                text: "text-duo-blue-dark",
                id: "complete-time",
              },
            ].map((s, i) => (
              <motion.div
                key={s.label}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 + i * 0.12 }}
                className={cn("overflow-hidden rounded-2xl border-2 bg-white", s.border)}
              >
                <p className={cn("py-1 text-xs font-black text-white", s.bg)}>{s.label}</p>
                <p className={cn("flex items-center justify-center gap-1 py-3 font-heading text-2xl font-black", s.text)} data-testid={s.id}>
                  <s.icon className="h-5 w-5" />
                  {s.value}
                </p>
              </motion.div>
            ))}
          </div>
          <p className="mt-5 text-sm font-bold text-duo-muted" data-testid="complete-summary">
            本轮 {total} 个语块 · 一次答对 {total - wrongIds.size} 个 · 已掌握总数 {result.mastered_count}
          </p>
        </div>
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3 px-6 pb-safe sm:flex-row">
          <DuoButton variant="white" size="lg" className="flex-1" data-testid="complete-again-button" onClick={() => nav(`/lesson?extra=1&r=${Date.now()}`)}>
            再练一轮
          </DuoButton>
          <DuoButton size="lg" className="flex-1" data-testid="complete-continue-button" onClick={() => nav("/")}>
            继续
          </DuoButton>
        </div>
      </div>
    );
  }

  if (!current) {
    // Resumed a round whose last answer was already saved — only the settlement is missing.
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-duo-cream px-6 text-center" data-testid="lesson-settle">
        <p className="font-heading text-2xl font-black">本轮题目已全部答完</p>
        <p className="text-duo-muted">点击结算，领取经验并完成今日打卡</p>
        <DuoButton
          size="lg"
          data-testid="settle-button"
          disabled={complete.isPending}
          onClick={() =>
            complete.mutate({ correct: total - wrongIds.size, total, duration_sec: Math.round((Date.now() - startedAt.current) / 1000) })
          }
        >
          {complete.isPending ? "结算中…" : "结算本轮"}
        </DuoButton>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-duo-cream">
      {/* Top progress */}
      <div className="sticky top-0 z-20 bg-duo-cream/95 backdrop-blur pt-safe">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 pb-3 sm:px-6">
          <button type="button" aria-label="退出" data-testid="lesson-quit-button" onClick={() => setQuitOpen(true)} className="text-[#AFAFAF] hover:text-duo-muted">
            <X className="h-7 w-7" strokeWidth={3} />
          </button>
          <div className="h-4 flex-1 overflow-hidden rounded-full bg-[#E5E5E5]" data-testid="lesson-progress">
            <div
              className="relative h-full rounded-full bg-duo-green"
              style={{ width: `${Math.max(progress * 100, 4)}%`, transition: "width 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)" }}
            >
              <span className="absolute left-2 right-2 top-1 h-1 rounded-full bg-white/30" />
            </div>
          </div>
          <span className="font-heading text-sm font-black text-duo-muted" data-testid="lesson-progress-text">
            {doneIds.size}/{total}
          </span>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 pb-48 pt-4 sm:px-6 sm:pt-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-[#CE82FF]/15 px-2.5 py-1 text-xs font-black uppercase tracking-wider text-[#9B4DCA]" data-testid="question-type">
            {QTYPE_LABEL[current.type]}
          </span>
          {current.card.source === "vocab" && (
            <span className="rounded-lg bg-[#FFF8DB] px-2.5 py-1 text-xs font-black text-[#7A5300]" data-testid="vocab-badge">
              生词本
            </span>
          )}
          {current.card.review_count === 0 && !current.retry && (
            <span className="rounded-lg bg-duo-blue-soft px-2.5 py-1 text-xs font-black text-[#0369A1]">今日必练 NEW</span>
          )}
          {current.retry && (
            <span className="flex items-center gap-1 rounded-lg bg-duo-red-soft px-2.5 py-1 text-xs font-black text-[#A31616]" data-testid="retry-badge">
              <Flag className="h-3.5 w-3.5" /> 错题重练
            </span>
          )}
          <AnimatePresence>
            {combo >= 2 && (
              <motion.span
                key={combo}
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="rounded-lg bg-[#FFF5E8] px-2.5 py-1 text-xs font-black text-duo-orange"
                data-testid="combo-badge"
              >
                🔥 连对 {combo}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <motion.div key={current.uid} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}>
          <Exercise q={current} locked={!!feedback} onSubmit={submit} />
        </motion.div>
      </main>

      {/* Feedback sheet */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            key={feedback.q.uid}
            initial={{ y: 160, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 160, opacity: 0, transition: { duration: 0.15 } }}
            transition={{ type: "spring", damping: 22, stiffness: 300 }}
            className={cn("fixed inset-x-0 bottom-0 z-40 pb-safe", feedback.correct ? "bg-duo-green-soft" : "bg-duo-red-soft")}
            data-testid={feedback.correct ? "feedback-correct" : "feedback-wrong"}
          >
            <div className={cn("mx-auto max-w-3xl px-4 pt-5 sm:px-6", !feedback.correct && "animate-shake")}>
              <FeedbackBody q={feedback.q} fb={feedback} />
              <DuoButton
                variant={feedback.correct ? "green" : "red"}
                size="lg"
                className="mt-4 w-full sm:ml-auto sm:flex sm:w-56"
                data-testid="continue-button"
                disabled={complete.isPending}
                onClick={next}
              >
                {complete.isPending ? "结算中…" : "继续"}
              </DuoButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={quitOpen}
        onOpenChange={setQuitOpen}
        title="确定要退出本轮练习吗？"
        description="本轮进度和待重练的错题已自动保存，回到首页点「继续上次练习」就能接着练（当天有效）。"
        confirmLabel="退出"
        testId="quit-dialog"
        onConfirm={() => {
          stop();
          for (const k of ["dashboard", "cards", "vocab", "lesson-progress"]) qc.invalidateQueries({ queryKey: [k] });
          nav("/");
        }}
      />
    </div>
  );
}

function FeedbackBody({ q, fb }: { q: Question; fb: Feedback }) {
  const c = q.card;
  const tone = fb.correct ? "text-[#1A5900]" : "text-[#A31616]";
  let answerLine: string | null = null;
  if (!fb.correct) {
    if (q.type === "cloze") answerLine = q.blank ?? c.chunk;
    else if (q.type === "meaning") answerLine = c.meaning;
    else if (q.type === "wordbank") answerLine = c.example;
    else answerLine = c.example || c.chunk;
  }
  return (
    <div className={cn("space-y-2", tone)}>
      <p className="flex items-center gap-2 font-heading text-2xl font-black" data-testid="feedback-title">
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl", fb.correct ? "text-duo-green" : "text-duo-red")}>
          {fb.correct ? "✓" : "✕"}
        </span>
        {fb.title}
      </p>
      {answerLine && (
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <p className="text-sm font-black">正确答案：</p>
            <p className="text-base font-semibold" data-testid="feedback-answer">
              {q.type === "cloze" || q.type === "meaning" ? answerLine : <Highlight text={answerLine} chunk={c.chunk} />}
            </p>
          </div>
          <SpeakButton text={c.example || c.chunk} testId="feedback-speak-button" size="sm" />
        </div>
      )}
      <div className="rounded-2xl bg-white/60 p-3 text-sm" data-testid="feedback-explain">
        <p>
          <span className="font-black">{c.chunk}</span>
          {c.meaning && <span className="opacity-80">（{c.meaning}）</span>}
        </p>
        {fb.correct && c.example && (
          <p className="mt-1 opacity-90">
            <Highlight text={c.example} chunk={c.chunk} />
          </p>
        )}
        {c.original && (
          <p className="mt-1 opacity-75">
            <span className="font-bold">原话：</span>
            <span className="line-through decoration-current/40">{c.original}</span>
          </p>
        )}
        {!fb.correct && <p className="mt-1 font-bold opacity-80">这题会在本轮最后再出现一次，下次复习间隔重置为 1 天。</p>}
      </div>
    </div>
  );
}
