import { useState } from "react";
import { BookmarkCheck, BookmarkPlus, Loader2, Volume2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { cleanWord, errMsg, useToggleVocab, useVocab, useWord } from "@/lib/queries";
import { speak } from "@/lib/speech";
import { findChunk } from "@/lib/lesson";

/**
 * English sentence where every word is tappable: tap → popover with US phonetic,
 * Chinese meaning, pronunciation and 「加入生词本」. Punctuation stays in place but is
 * stripped for lookup. Clicks never bubble (so a parent "play sentence" handler isn't triggered).
 */
export default function WordText({ text, chunk, className }: { text: string; chunk?: string; className?: string }) {
  const hit = chunk ? findChunk(text, chunk) : null;
  const start = hit ? hit.before.length : -1;
  const end = hit ? start + hit.match.length : -1;
  const parts = text.split(/(\s+)/);
  let offset = 0;
  return (
    <span className={className} data-testid="word-text">
      {parts.map((p, i) => {
        const at = offset;
        offset += p.length;
        if (!p || /^\s+$/.test(p)) return p;
        const m = p.match(/^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/s);
        const lead = m?.[1] ?? "";
        const core = m?.[2] ?? p;
        const trail = m?.[3] ?? "";
        const marked = hit !== null && at < end && at + p.length > start;
        if (!/[A-Za-z]/.test(core)) return <span key={i}>{p}</span>;
        return (
          <span key={i} className={cn(marked && "rounded-md bg-duo-gold/35 font-extrabold text-duo-ink")}>
            {lead}
            <WordToken word={core} sentence={text} />
            {trail}
          </span>
        );
      })}
    </span>
  );
}

function WordToken({ word, sentence }: { word: string; sentence: string }) {
  const [open, setOpen] = useState(false);
  const key = cleanWord(word);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-testid={`word-${key}`}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "inline cursor-pointer rounded-[6px] px-[1px] align-baseline font-[inherit] text-inherit transition-colors duration-150",
          "hover:bg-duo-blue-soft hover:text-[#0369A1] hover:underline hover:decoration-duo-blue/50 hover:decoration-2 hover:underline-offset-4",
          open && "bg-duo-blue-soft text-[#0369A1]",
        )}
      >
        {word}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={8}
        className="w-72 rounded-2xl border-2 border-b-4 border-duo-line bg-white p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="word-popover"
      >
        {open && <WordCard word={word} sentence={sentence} />}
      </PopoverContent>
    </Popover>
  );
}

function WordCard({ word, sentence }: { word: string; sentence: string }) {
  const q = useWord(word, true);
  const vocab = useVocab();
  const toggle = useToggleVocab();
  const key = cleanWord(q.data?.lemma ?? word);
  const saved = !vocab.isError && (vocab.data ?? []).some((v) => v.word === key || v.word === cleanWord(word));

  if (q.isPending) {
    return (
      <div className="flex items-center gap-2 py-3 text-sm font-bold text-duo-muted" data-testid="word-loading">
        <Loader2 className="h-4 w-4 animate-spin" /> 查词中…
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="space-y-2" data-testid="word-error">
        <p className="font-heading text-lg font-black">{cleanWord(word)}</p>
        <p className="text-sm font-semibold text-duo-red">{errMsg(q.error, "查词失败，请检查网络后再试")}</p>
        <button type="button" onClick={() => q.refetch()} className="text-sm font-extrabold text-duo-blue" data-testid="word-retry-button">
          重试
        </button>
      </div>
    );
  }
  const d = q.data;
  const meaning = [d.pos.join(" / "), d.meaning].filter(Boolean).join("  ");
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-heading text-2xl font-black leading-tight" data-testid="word-lemma">
            {d.lemma}
          </p>
          {d.phonetic && (
            <p className="mt-0.5 font-mono text-sm text-duo-muted" data-testid="word-phonetic">
              美 {d.phonetic}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="朗读单词"
          data-testid="word-speak-button"
          onClick={() => speak(d.lemma, { id: `word-${d.lemma}` })}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-b-4 border-duo-blue-dark bg-duo-blue text-white transition-[transform,border-width,margin] duration-100 active:mb-[4px] active:translate-y-[4px] active:border-b-0"
        >
          <Volume2 className="h-5 w-5" strokeWidth={2.5} />
        </button>
      </div>
      <p className="rounded-xl bg-[#FBFBFA] px-3 py-2 text-[15px] font-semibold leading-relaxed" data-testid="word-meaning">
        {meaning || "暂无中文释义"}
      </p>
      <button
        type="button"
        data-testid="word-vocab-toggle"
        disabled={toggle.isPending}
        onClick={() =>
          toggle.mutate({
            item: { word: key, phonetic: d.phonetic, meaning, source_sentence: sentence },
            remove: saved,
          })
        }
        className={cn(
          "flex h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-b-4 font-heading text-sm font-extrabold transition-[transform,border-width] duration-100 active:translate-y-[2px] active:border-b-2",
          saved
            ? "border-duo-green border-b-duo-green-dark bg-duo-green-soft text-[#1A5900]"
            : "border-duo-line border-b-[#D1D5DB] bg-white text-duo-blue",
        )}
      >
        {saved ? <BookmarkCheck className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
        {saved ? "✓ 已在生词本" : "+ 加入生词本"}
      </button>
    </div>
  );
}
