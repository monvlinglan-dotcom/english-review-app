import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Headphones, ListMusic, Pause, Play, Repeat, Square, ThumbsDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { DuoButton, SpeedToggle } from "@/components/duo";
import { useDays, useMarkSentence, useSentences } from "@/lib/queries";
import { speak, stop, useSpeech } from "@/lib/speech";
import type { Sentence } from "@/lib/types";
import WordText from "@/components/WordText";

const GAP_MS = 1500; // pause between sentences so you can repeat out loud

export default function Shadowing() {
  const sentences = useSentences();
  const days = useDays();
  const mark = useMarkSentence();
  const { speakingId } = useSpeech();
  const [mode, setMode] = useState<{ kind: "loop" | "list"; id: string; groupKey?: string } | null>(null);
  const token = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  const list = sentences.isError ? [] : (sentences.data ?? []);
  const topicByDate = useMemo(
    () => Object.fromEntries((days.isError ? [] : (days.data ?? [])).map((d) => [d.date, d.topic])),
    [days.data, days.isError],
  );
  const groups = useMemo(() => {
    const m = new Map<string, Sentence[]>();
    for (const s of list) m.set(s.date, [...(m.get(s.date) ?? []), s]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [list]);

  const halt = () => {
    token.current++;
    window.clearTimeout(timer.current);
    stop();
    setMode(null);
  };
  useEffect(() => () => {
    token.current++;
    window.clearTimeout(timer.current);
    stop();
  }, []);

  const playOne = (s: Sentence) => {
    token.current++;
    window.clearTimeout(timer.current);
    setMode(null);
    speak(s.text, { id: `sh-${s.id}` });
  };

  const loop = (s: Sentence) => {
    if (mode?.kind === "loop" && mode.id === s.id) return halt();
    const t = ++token.current;
    window.clearTimeout(timer.current);
    setMode({ kind: "loop", id: s.id });
    const run = () => {
      if (token.current !== t) return;
      speak(s.text, { id: `sh-${s.id}`, onEnd: () => (timer.current = window.setTimeout(run, GAP_MS)) });
    };
    run();
  };

  const playList = (items: Sentence[], groupKey: string) => {
    if (mode?.kind === "list" && mode.groupKey === groupKey) return halt();
    const t = ++token.current;
    window.clearTimeout(timer.current);
    const step = (i: number) => {
      if (token.current !== t) return;
      if (i >= items.length) {
        setMode(null);
        return;
      }
      setMode({ kind: "list", id: items[i].id, groupKey });
      speak(items[i].text, { id: `sh-${items[i].id}`, onEnd: () => (timer.current = window.setTimeout(() => step(i + 1), GAP_MS)) });
    };
    step(0);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 pt-safe sm:px-6 md:pt-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-heading text-3xl font-black">
            <Headphones className="h-8 w-8 text-duo-blue" /> 跟读清单
          </h1>
          <p className="mt-1 text-sm font-semibold text-duo-muted">按日期分组 · 点句子发声、点单词查义 · 每句后留 1.5 秒跟读停顿</p>
        </div>
        <SpeedToggle />
      </header>

      <div className="mb-5 flex flex-wrap gap-3">
        <DuoButton
          variant="blue"
          size="md"
          data-testid="play-all-button"
          disabled={!list.length}
          onClick={() => playList(groups.flatMap(([, g]) => g), "all")}
        >
          {mode?.groupKey === "all" ? <Pause className="h-5 w-5" /> : <ListMusic className="h-5 w-5" />}
          {mode?.groupKey === "all" ? "暂停连续播放" : "连续播放全部"}
        </DuoButton>
        {mode && (
          <DuoButton variant="white" size="md" data-testid="stop-button" onClick={halt}>
            <Square className="h-4 w-4 fill-current" /> 停止
          </DuoButton>
        )}
      </div>

      {sentences.isPending && <div className="h-40 animate-pulse rounded-3xl bg-white" />}
      {!sentences.isPending && !list.length && (
        <div className="rounded-3xl border-2 border-dashed border-duo-line bg-white p-8 text-center text-duo-muted" data-testid="shadowing-empty">
          还没有跟读句子。导入复盘文档后，「纯英文跟读区」的句子会出现在这里。
        </div>
      )}

      <div className="space-y-6">
        {groups.map(([date, items]) => (
          <section key={date} className="rounded-[24px] border-2 border-b-[6px] border-duo-line bg-white p-4 sm:p-5" data-testid={`shadow-group-${date}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-wider text-duo-blue">{date}</p>
                <h2 className="font-heading text-lg font-extrabold leading-snug">{topicByDate[date] ?? "复盘"}</h2>
              </div>
              <DuoButton variant="green" size="sm" data-testid={`play-group-${date}`} onClick={() => playList(items, date)}>
                {mode?.groupKey === date ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                {mode?.groupKey === date ? "暂停" : "连续播放"}
              </DuoButton>
            </div>
            <ol className="space-y-2">
              {items.map((s, i) => {
                const active = speakingId === `sh-${s.id}` || mode?.id === s.id;
                const looping = mode?.kind === "loop" && mode.id === s.id;
                return (
                  <li
                    key={s.id}
                    data-testid={`sentence-row-${s.id}`}
                    className={cn(
                      "rounded-2xl border-2 p-3 transition-colors",
                      active ? "border-duo-blue bg-duo-blue-soft" : "border-transparent bg-[#FBFBFA]",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white text-xs font-black text-duo-muted">{i + 1}</span>
                      <div
                        role="button"
                        tabIndex={0}
                        className="flex-1 cursor-pointer text-left text-[17px] font-semibold leading-relaxed"
                        data-testid={`sentence-text-${s.id}`}
                        onClick={() => playOne(s)}
                        onKeyDown={(e) => e.key === "Enter" && playOne(s)}
                      >
                        <WordText text={s.text} />
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 pl-9">
                      <button
                        type="button"
                        data-testid={`sentence-play-${s.id}`}
                        onClick={() => playOne(s)}
                        className="flex h-9 items-center gap-1 rounded-xl border-b-4 border-duo-blue-dark bg-duo-blue px-3 text-sm font-extrabold text-white active:mb-[4px] active:translate-y-[4px] active:border-b-0"
                      >
                        <Play className="h-4 w-4 fill-current" /> 播放
                      </button>
                      <button
                        type="button"
                        data-testid={`sentence-loop-${s.id}`}
                        onClick={() => loop(s)}
                        className={cn(
                          "flex h-9 items-center gap-1 rounded-xl border-2 border-b-4 px-3 text-sm font-extrabold active:translate-y-[2px] active:border-b-2",
                          looping ? "border-duo-orange border-b-duo-orange-dark bg-[#FFF5E8] text-duo-orange" : "border-duo-line border-b-[#D1D5DB] bg-white text-duo-muted",
                        )}
                      >
                        <Repeat className="h-4 w-4" /> {looping ? "循环中" : "单句循环"}
                      </button>
                      <div className="ml-auto flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`sentence-practice-${s.id}`}
                          onClick={() => mark.mutate({ id: s.id, fluent: false })}
                          className="flex h-9 items-center gap-1 rounded-xl px-2 text-xs font-bold text-duo-muted hover:bg-black/5"
                          title="还需多练"
                        >
                          <ThumbsDown className="h-4 w-4" /> 还需多练
                        </button>
                        <button
                          type="button"
                          data-testid={`sentence-fluent-${s.id}`}
                          onClick={() => mark.mutate({ id: s.id, fluent: true })}
                          className="flex h-9 items-center gap-1 rounded-xl bg-duo-green-soft px-2.5 text-xs font-extrabold text-[#1A5900]"
                          title="已流畅跟读"
                        >
                          <CheckCircle2 className="h-4 w-4" /> 已流畅 {s.fluent_count > 0 && `×${s.fluent_count}`}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
