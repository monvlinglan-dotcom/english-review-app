/**
 * Parser for the daily speaking-review document (port of the original backend parser).
 * Accepts Markdown (`#`, `##`, `-`, `**`) and the plain text Apps Script `getBody().getText()`
 * returns (headings / bullets / list numbers stripped), even when flattened onto one line.
 * No regex lookbehind anywhere — older iOS Safari throws on it at parse time.
 */

export interface ParsedChunk {
  chunk: string;
  meaning: string;
  example: string;
  original: string;
  source: "diagnosis" | "bonus";
}
export interface ParsedQuiz {
  prompt: string;
  target: string;
}
export interface ParsedDay {
  date: string;
  topic: string;
  chunks: ParsedChunk[];
  sentences: string[];
  quizzes: ParsedQuiz[];
  warmup: string[];
}

const DATE_RE = /^(\d{4}-\d{2}-\d{2})\s*[｜|丨]\s*(.+)$/;
const CHUNK_RE = /^核心语块\s*[（(]\s*chunk\s*[)）]\s*[:：]\s*(.+)$/i;
const REPLACE_RE = /^地道美式替换\s*[:：]\s*(.+)$/;
const ORIGINAL_RE = /^我的原话\s*[:：]\s*(.+)$/;
const EXAMPLE_RE = /^例句\s*[:：]\s*(.+)$/;
const QUIZ_RE = /^(?:\d+\s*[.、)）]\s*)?(.+?)\s*[（(]\s*目标语块\s*[:：]\s*(.+?)\s*[)）]\s*[。.]?\s*$/;
const CJK_RE = /[\u4e00-\u9fff]/;
const LATIN_RE = /[A-Za-z]/;

const SPLIT_BEFORE = [
  "#{1,6}\\s",
  "-\\s+核心语块",
  "核心语块\\s*[（(]\\s*Chunk",
  "-?\\s*地道美式替换\\s*[:：]",
  "-?\\s*我的原话\\s*[:：]",
  "-?\\s*例句\\s*[:：]",
  "\\d+\\.\\s*(?=[\\u4e00-\\u9fff])",
  "Item\\s+\\d+",
];
const SPLIT_RE = new RegExp("\\s+(?=(?:" + SPLIT_BEFORE.join("|") + "))");
const SECTION_HEAD_RE =
  /^(?:\d+\s*[.、]\s*)?[\u4e00-\u9fff]*?(高频卡壳诊断|拓展地道语块|跟读区|场景造句小测验|场景造句|热身包)[\u4e00-\u9fff]*\s*(?:[（(][^）)]*[）)])?/;

function clean(line: string): string {
  let s = line.trim().replace(/\u00a0/g, " ");
  s = s.replace(/^#{1,6}\s*/, "");
  s = s.replace(/^[-*•·●▪◦]\s+/, "");
  s = s.replace(/\*\*/g, "").replace(/__/g, "");
  s = s.replace(/^>\s*/, "");
  return s.trim();
}

/** Split "a. B" style runs into sentences without lookbehind. */
function splitSentences(line: string): string[] {
  const out: string[] = [];
  const re = /([.!?])\s+(?=[A-Z"'“])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    out.push(line.slice(last, m.index + 1));
    last = m.index + m[0].length;
  }
  out.push(line.slice(last));
  return out;
}

export function splitChunkMeaning(raw: string): [string, string] {
  const r = raw.trim();
  let idx = r.indexOf("（");
  if (idx < 0) {
    const m = /\((?=[^)]*[\u4e00-\u9fff])/.exec(r);
    idx = m ? m.index : -1;
  }
  if (idx <= 0) return [r, ""];
  const chunk = r.slice(0, idx).trim();
  const meaning = r
    .slice(idx + 1)
    .trim()
    .replace(/[)）]\s*$/, "")
    .trim();
  return [chunk, meaning];
}

function sectionOf(t: string): number | null {
  if (t.includes("高频卡壳")) return 1;
  if (t.includes("拓展地道语块") || t.includes("Bonus Chunks")) return 2;
  if (t.includes("跟读区") || t.includes("Shadowing Zone")) return 3;
  if (t.includes("场景造句")) return 4;
  if (t.includes("热身包") || t.includes("明日开场")) return 5;
  return null;
}

export function parseDocument(text: string): ParsedDay[] {
  const rawLines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const flattened = rawLines.filter((l) => l.trim()).length < 6;
  const lines: string[] = [];
  for (const rl of rawLines) lines.push(...rl.split(SPLIT_RE));

  const days: ParsedDay[] = [];
  let day: ParsedDay | null = null;
  let section: number | null = null;
  let current: ParsedChunk | null = null;

  const queue = [...lines].reverse();
  while (queue.length) {
    let line = clean(queue.pop()!);
    if (!line) continue;
    const hm = SECTION_HEAD_RE.exec(line);
    if (hm && hm[0].length < line.length && !line.includes("目标语块")) {
      queue.push(line.slice(hm[0].length).trim());
      line = line.slice(0, hm[0].length);
    }
    const dm = DATE_RE.exec(line);
    if (dm) {
      day = { date: dm[1], topic: dm[2].trim(), chunks: [], sentences: [], quizzes: [], warmup: [] };
      days.push(day);
      section = null;
      current = null;
      continue;
    }
    if (!day) continue;
    const sec = line.length < 60 && CJK_RE.test(line) && !line.includes("目标语块") ? sectionOf(line) : null;
    if (sec !== null && !CHUNK_RE.test(line)) {
      section = sec;
      current = null;
      continue;
    }
    if (/^Item\s*\d+\s*$/i.test(line)) {
      current = null;
      continue;
    }

    if (section === 1 || section === 2) {
      const cm = CHUNK_RE.exec(line);
      if (cm) {
        const [chunk, meaning] = splitChunkMeaning(cm[1]);
        current = { chunk, meaning, example: "", original: "", source: section === 1 ? "diagnosis" : "bonus" };
        day.chunks.push(current);
        continue;
      }
      if (!current) continue;
      const rep = REPLACE_RE.exec(line) ?? EXAMPLE_RE.exec(line);
      if (rep) {
        current.example = rep[1].trim();
        continue;
      }
      const orig = ORIGINAL_RE.exec(line);
      if (orig) current.original = orig[1].trim();
    } else if (section === 3) {
      if (LATIN_RE.test(line) && !CJK_RE.test(line)) {
        const parts = flattened ? splitSentences(line) : [line];
        for (const p of parts) if (p.trim()) day.sentences.push(p.trim());
      }
    } else if (section === 4) {
      const qm = QUIZ_RE.exec(line);
      if (qm) day.quizzes.push({ prompt: qm[1].trim(), target: qm[2].trim() });
    } else if (section === 5) {
      day.warmup.push(line);
    }
  }
  return days;
}

/** Dedupe key. Unicode-aware (Python's \w matched CJK; JS's \w doesn't). */
export function normKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
