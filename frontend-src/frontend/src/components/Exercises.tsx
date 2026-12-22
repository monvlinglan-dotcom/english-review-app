import { useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { CheckCircle2, Eye, MessageSquareQuote, RotateCcw, Sparkles, Turtle, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DuoButton, SpeakButton } from "@/components/duo";
import WordText from "@/components/WordText";
import { norm, type Question } from "@/lib/lesson";
import { speak, useSpeech } from "@/lib/speech";
import { sfx } from "@/lib/sfx";

export interface ExerciseProps {
  q: Question;
  locked: boolean;
  onSubmit: (correct: boolean, given?: string) => void;
}

export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-duo-line bg-white pb-safe">
      <div className="mx-auto flex max-w-3xl gap-3 px-4 pt-4 sm:px-6">{children}</div>
    </div>
  );
}

export function Highlight({ text, chunk, className }: { text: string; chunk: string; className?: string }) {
  return <WordText text={text} chunk={chunk} className={className} />;
}

function Title({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-heading text-2xl font-black text-duo-ink sm:text-[28px]" data-testid="exercise-title">
      {icon}
      {children}
    </h2>
  );
}

function MeaningChip({ meaning }: { meaning: string }) {
  if (!meaning) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-xl bg-duo-blue-soft px-3 py-1.5 text-sm font-bold text-[#0369A1]" data-testid="meaning-hint">
      <Sparkles className="h-4 w-4" /> 中文提示：{meaning}
    </span>
  );
}

/* ---------- 1. Cloze ---------- */
export function ClozeExercise({ q, locked, onSubmit }: ExerciseProps) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <div className="space-y-6">
        <Title>选出空缺的地道语块</Title>
        <MeaningChip meaning={q.card.meaning} />
        <div className="flex items-start gap-3 rounded-3xl border-2 border-duo-line bg-white p-5" data-testid="cloze-sentence">
          {locked ? <SpeakButton text={q.card.example} testId="cloze-speak-button" /> : null}
          <p className="text-xl font-semibold leading-relaxed sm:text-2xl">
            {q.before}
            <span
              className={cn(
                "mx-1 inline-block min-w-[7rem] border-b-4 px-2 text-center font-extrabold",
                picked ? "border-duo-blue text-duo-blue" : "border-[#D1D5DB] text-transparent",
              )}
            >
              {picked ?? "____"}
            </span>
            {q.after}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2" data-testid="cloze-options">
          {q.options!.map((o, i) => (
            <button
              key={o}
              type="button"
              disabled={locked}
              data-testid={`cloze-option-${i}`}
              onClick={() => {
                setPicked(o);
                speak(o, { id: `opt-${o}` });
              }}
              className={cn(
                "flex min-h-[60px] w-full items-center gap-3 rounded-2xl border-2 border-b-4 p-4 text-left text-lg font-bold transition-[transform,background-color,border-color] duration-100 active:translate-y-[2px] active:border-b-2",
                picked === o
                  ? "border-duo-blue border-b-duo-blue-dark bg-duo-blue-soft text-[#0369A1]"
                  : "border-duo-line border-b-[#D1D5DB] bg-white hover:bg-[#F9FAFB]",
              )}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-duo-line text-sm text-duo-muted">
                {i + 1}
              </span>
              {o}
            </button>
          ))}
        </div>
      </div>
      {!locked && (
        <ActionBar>
          <DuoButton
            size="lg"
            className="w-full sm:ml-auto sm:w-48"
            disabled={!picked}
            data-testid="check-button"
            onClick={() => onSubmit(norm(picked!) === norm(q.blank!), picked!)}
          >
            检查
          </DuoButton>
        </ActionBar>
      )}
    </>
  );
}

/* ---------- 2. Word bank ---------- */
export function WordBankExercise({ q, locked, onSubmit }: ExerciseProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const tiles = q.tiles!;
  const byId = Object.fromEntries(tiles.map((t) => [t.id, t.text]));
  const tileCls =
    "rounded-xl border-2 border-b-4 border-duo-line border-b-[#D1D5DB] bg-white px-3.5 py-2.5 text-base font-bold text-duo-ink shadow-sm transition-[transform,border-width] duration-100 active:translate-y-[2px] active:border-b-2 sm:text-lg";
  return (
    <>
      <div className="space-y-6">
        <Title>{q.card.original ? "把原话升级成地道美式表达" : "拼出地道美式句子"}</Title>
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-duo-orange/15 text-duo-orange">
            <MessageSquareQuote className="h-6 w-6" />
          </div>
          <div className="relative rounded-2xl border-2 border-duo-line bg-white px-4 py-3" data-testid="wordbank-prompt">
            {q.card.original ? (
              <>
                <p className="text-xs font-bold uppercase tracking-wider text-duo-muted">我的原话</p>
                <p className="mt-1 text-base font-medium italic text-duo-muted line-through decoration-duo-red/40">{q.card.original}</p>
              </>
            ) : null}
            <p className={cn("font-bold", q.card.original ? "mt-2 text-sm text-[#0369A1]" : "text-lg")}>
              用上「{q.card.meaning || q.card.chunk}」{q.card.original ? "说得更地道" : "这个语块"}
            </p>
          </div>
        </div>

        <LayoutGroup>
          <div
            className="flex min-h-[120px] flex-wrap content-start gap-2 border-y-2 border-duo-line py-4"
            style={{ backgroundImage: "linear-gradient(transparent 58px, #E5E7EB 58px, #E5E7EB 60px, transparent 60px)", backgroundSize: "100% 60px" }}
            data-testid="wordbank-answer"
          >
            {chosen.map((id) => (
              <motion.button
                layoutId={`${q.uid}-${id}`}
                key={id}
                type="button"
                disabled={locked}
                data-testid={`wordbank-chosen-${id}`}
                onClick={() => {
                  sfx.tap();
                  setChosen((c) => c.filter((x) => x !== id));
                }}
                className={tileCls}
              >
                {byId[id]}
              </motion.button>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-2" data-testid="wordbank-pool">
            {tiles.map((t) =>
              chosen.includes(t.id) ? (
                <span key={t.id} className="rounded-xl bg-[#E5E7EB] px-3.5 py-2.5 text-base font-bold text-transparent sm:text-lg">
                  {t.text}
                </span>
              ) : (
                <motion.button
                  layoutId={`${q.uid}-${t.id}`}
                  key={t.id}
                  type="button"
                  disabled={locked}
                  data-testid={`wordbank-tile-${t.id}`}
                  onClick={() => {
                    speak(t.text, { id: `tile-${t.id}` });
                    setChosen((c) => [...c, t.id]);
                  }}
                  className={tileCls}
                >
                  {t.text}
                </motion.button>
              ),
            )}
          </div>
        </LayoutGroup>
      </div>
      {!locked && (
        <ActionBar>
          <DuoButton variant="white" size="lg" className="hidden sm:inline-flex" data-testid="wordbank-reset-button" onClick={() => setChosen([])}>
            <RotateCcw className="h-5 w-5" /> 重来
          </DuoButton>
          <DuoButton
            size="lg"
            className="w-full sm:ml-auto sm:w-48"
            disabled={chosen.length === 0}
            data-testid="check-button"
            onClick={() => {
              const given = chosen.map((id) => byId[id]).join(" ");
              onSubmit(norm(given) === norm(q.solution!.join(" ")), given);
            }}
          >
            检查
          </DuoButton>
        </ActionBar>
      )}
    </>
  );
}

/* ---------- 3. Shadowing ---------- */
export function ShadowExercise({ q, locked, onSubmit }: ExerciseProps) {
  const [shown, setShown] = useState(false);
  const { speakingId } = useSpeech();
  const text = q.card.example;
  const playing = speakingId?.startsWith(`shadow-${q.uid}`);
  return (
    <>
      <div className="space-y-6">
        <Title>听一听，大声跟读</Title>
        <p className="text-duo-muted">先听美音原声，再模仿语调、连读和重音。可切换慢速逐词跟读。</p>
        <div className="flex items-center gap-4">
          <button
            type="button"
            data-testid="shadow-play-normal"
            onClick={() => speak(text, { id: `shadow-${q.uid}-n`, rate: 1 })}
            className="flex h-28 w-28 items-center justify-center rounded-3xl border-b-[6px] border-duo-blue-dark bg-duo-blue text-white transition-[transform,border-width,margin] duration-100 active:mb-[6px] active:translate-y-[6px] active:border-b-0"
            aria-label="正常语速播放"
          >
            <Volume2 className="h-14 w-14" strokeWidth={2.4} />
          </button>
          <button
            type="button"
            data-testid="shadow-play-slow"
            onClick={() => speak(text, { id: `shadow-${q.uid}-s`, rate: 0.75 })}
            className="flex h-20 w-20 items-center justify-center rounded-3xl border-b-[6px] border-duo-blue-dark bg-duo-blue text-white transition-[transform,border-width,margin] duration-100 active:mb-[6px] active:translate-y-[6px] active:border-b-0"
            aria-label="慢速 0.75x 播放"
          >
            <Turtle className="h-10 w-10" strokeWidth={2.4} />
          </button>
          <div className="flex h-10 items-end gap-1" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={cn("w-1.5 origin-bottom rounded-full bg-duo-blue/70", playing ? "animate-wave" : "")}
                style={{ height: `${40 - Math.abs(2 - i) * 9}px`, animationDelay: `${i * 0.12}s`, transform: playing ? undefined : "scaleY(0.35)" }}
              />
            ))}
          </div>
        </div>
        <div className="text-xs font-bold text-duo-muted">
          <span className="mr-3">🔊 正常语速 1.0x</span>
          <span>🐢 慢速跟读 0.75x</span>
        </div>

        <button
          type="button"
          data-testid="shadow-reveal-button"
          onClick={() => setShown((s) => !s)}
          className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-duo-blue"
        >
          <Eye className="h-4 w-4" /> {shown ? "收起原句" : "展开原句对比"}
        </button>
        <AnimatePresence>
          {(shown || locked) && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="space-y-3 rounded-3xl border-2 border-duo-line bg-white p-5"
              data-testid="shadow-transcript"
            >
              <p className="text-xl font-semibold leading-relaxed">
                <Highlight text={text} chunk={q.card.chunk} />
              </p>
              {q.card.original && (
                <p className="border-t-2 border-dashed border-duo-line pt-3 text-sm text-duo-muted">
                  <span className="font-bold">我的原话：</span>
                  {q.card.original}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {!locked && (
        <ActionBar>
          <DuoButton variant="white" size="lg" className="flex-1 sm:flex-none sm:w-48" data-testid="shadow-more-practice-button" onClick={() => onSubmit(false)}>
            还需多练
          </DuoButton>
          <DuoButton size="lg" className="flex-1 sm:ml-auto sm:w-48 sm:flex-none" data-testid="shadow-fluent-button" onClick={() => onSubmit(true)}>
            已流畅跟读
          </DuoButton>
        </ActionBar>
      )}
    </>
  );
}

/* ---------- 4. Output (scenario translation) ---------- */
export function OutputExercise({ q, locked, onSubmit }: ExerciseProps) {
  const [text, setText] = useState("");
  const [flipped, setFlipped] = useState(false);
  const prompt = q.quiz?.prompt ?? `请用这个语块说一句话：${q.card.meaning || q.card.chunk}`;
  const target = q.quiz?.target ?? q.card.chunk;
  const usedTarget = text.trim() && norm(text).includes(norm(target));
  return (
    <>
      <div className="space-y-5">
        <Title>中译英挑战</Title>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-duo-muted">目标语块</span>
          <button
            type="button"
            data-testid="output-target-chunk"
            onClick={() => speak(target, { id: `target-${q.uid}` })}
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-b-4 border-duo-gold border-b-[#E5A500] bg-[#FFF8DB] px-3 py-1.5 font-extrabold text-[#7A5300] active:translate-y-[2px] active:border-b-2"
          >
            <Volume2 className="h-4 w-4" /> {target}
          </button>
        </div>

        <div className="[perspective:1200px]">
          <motion.div
            animate={{ rotateY: flipped ? 180 : 0 }}
            transition={{ type: "spring", damping: 22, stiffness: 180 }}
            className="relative min-h-[170px] [transform-style:preserve-3d]"
          >
            <div className="absolute inset-0 flex flex-col justify-center rounded-3xl border-2 border-b-4 border-duo-line bg-white p-6 [backface-visibility:hidden]" data-testid="output-prompt">
              <p className="text-xs font-bold uppercase tracking-wider text-duo-muted">场景</p>
              <p className="mt-2 text-xl font-bold leading-relaxed sm:text-2xl">{prompt}</p>
            </div>
            <div
              className="absolute inset-0 flex flex-col justify-center rounded-3xl border-2 border-b-4 border-duo-green border-b-duo-green-dark bg-[#F3FFE9] p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
              data-testid="output-reference"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-duo-green-dark">参考思路</p>
              <div className="mt-2 flex items-start gap-3">
                <p className="flex-1 text-lg font-semibold leading-relaxed">
                  <Highlight text={q.card.example || target} chunk={target} />
                </p>
                <SpeakButton text={q.card.example || target} testId="output-reference-speak" size="sm" />
              </div>
              <p className="mt-2 text-sm text-duo-muted">
                {target}：{q.card.meaning}
              </p>
            </div>
          </motion.div>
        </div>

        <textarea
          data-testid="output-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={locked}
          rows={3}
          placeholder="在这里输入你的英文翻译（也可以先默念，再翻转核对）"
          className="w-full resize-none rounded-2xl border-2 border-duo-line bg-[#FBFBFA] p-4 text-base font-medium outline-none transition-colors focus:border-duo-blue"
        />
        {flipped && text.trim() && (
          <p className={cn("flex items-center gap-1.5 text-sm font-bold", usedTarget ? "text-duo-green-dark" : "text-duo-orange-dark")} data-testid="output-target-check">
            <CheckCircle2 className="h-4 w-4" />
            {usedTarget ? "你用上了目标语块，赞！" : "还没用上目标语块，试着把它放进句子里"}
          </p>
        )}
      </div>
      {!locked && (
        <ActionBar>
          {!flipped ? (
            <DuoButton size="lg" variant="blue" className="w-full sm:ml-auto sm:w-56" data-testid="output-flip-button" onClick={() => setFlipped(true)}>
              翻转核对
            </DuoButton>
          ) : (
            <>
              <DuoButton variant="white" size="lg" className="flex-1 sm:flex-none sm:w-44" data-testid="output-wrong-button" onClick={() => onSubmit(false, text)}>
                还需多练
              </DuoButton>
              <DuoButton size="lg" className="flex-1 sm:ml-auto sm:w-44 sm:flex-none" data-testid="output-correct-button" onClick={() => onSubmit(true, text)}>
                我答对了
              </DuoButton>
            </>
          )}
        </ActionBar>
      )}
    </>
  );
}

/* ---------- 5. Meaning choice (vocab-book words) ---------- */
export function MeaningExercise({ q, locked, onSubmit }: ExerciseProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const word = q.card.chunk;
  return (
    <>
      <div className="space-y-6">
        <Title>选出这个生词的意思</Title>
        <div className="flex items-center gap-4 rounded-3xl border-2 border-b-4 border-duo-line bg-white p-5" data-testid="meaning-word-card">
          <SpeakButton text={word} id={`mw-${q.uid}`} size="lg" testId="meaning-speak-button" />
          <div className="min-w-0">
            <p className="font-heading text-3xl font-black leading-tight sm:text-4xl" data-testid="meaning-word">
              {word}
            </p>
            {q.card.phonetic && <p className="mt-1 font-mono text-sm text-duo-muted">美 {q.card.phonetic}</p>}
          </div>
        </div>
        {q.card.example && locked && (
          <p className="rounded-2xl bg-[#FBFBFA] p-3 text-[15px] leading-relaxed text-duo-muted" data-testid="meaning-source">
            <span className="font-bold text-duo-ink">来源：</span>
            <Highlight text={q.card.example} chunk={word} />
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2" data-testid="meaning-options">
          {q.meanings!.map((m, i) => (
            <button
              key={m}
              type="button"
              disabled={locked}
              data-testid={`meaning-option-${i}`}
              onClick={() => {
                sfx.tap();
                setPicked(m);
              }}
              className={cn(
                "flex min-h-[60px] w-full items-center gap-3 rounded-2xl border-2 border-b-4 p-4 text-left text-base font-bold transition-[transform,background-color,border-color] duration-100 active:translate-y-[2px] active:border-b-2",
                picked === m
                  ? "border-duo-blue border-b-duo-blue-dark bg-duo-blue-soft text-[#0369A1]"
                  : "border-duo-line border-b-[#D1D5DB] bg-white hover:bg-[#F9FAFB]",
              )}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-duo-line text-sm text-duo-muted">
                {i + 1}
              </span>
              {m}
            </button>
          ))}
        </div>
      </div>
      {!locked && (
        <ActionBar>
          <DuoButton
            size="lg"
            className="w-full sm:ml-auto sm:w-48"
            disabled={!picked}
            data-testid="check-button"
            onClick={() => onSubmit(picked === q.card.meaning, picked!)}
          >
            检查
          </DuoButton>
        </ActionBar>
      )}
    </>
  );
}
