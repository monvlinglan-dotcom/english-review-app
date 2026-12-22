import type { Card, Quiz } from "@/lib/types";

export type QType = "cloze" | "wordbank" | "shadow" | "output" | "meaning";
export const QTYPE_LABEL: Record<QType, string> = {
  cloze: "语块挖空",
  wordbank: "词块拼句",
  shadow: "听音跟读",
  output: "场景造句",
  meaning: "看词选义",
};
const ORDER: QType[] = ["cloze", "wordbank", "shadow", "output"];

export interface Tile {
  id: string;
  text: string;
}

export interface Question {
  uid: string;
  type: QType;
  card: Card;
  retry: boolean;
  // cloze
  before?: string;
  after?: string;
  blank?: string;
  options?: string[];
  // wordbank
  tiles?: Tile[];
  solution?: string[];
  // output
  quiz?: Quiz;
  // meaning (vocab words): pick the Chinese meaning
  meanings?: string[];
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\w\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Locate the chunk inside its example sentence (case-insensitive, apostrophe-tolerant). */
export function findChunk(example: string, chunk: string): { before: string; match: string; after: string } | null {
  if (!example || !chunk) return null;
  const e = example.replace(/[’‘]/g, "'");
  const idx = e.toLowerCase().indexOf(chunk.toLowerCase().replace(/[’‘]/g, "'"));
  if (idx < 0) return null;
  return { before: example.slice(0, idx), match: example.slice(idx, idx + chunk.length), after: example.slice(idx + chunk.length) };
}

function buildTiles(card: Card): { tiles: Tile[]; solution: string[] } | null {
  const sentence = card.example.trim();
  if (!sentence) return null;
  const hit = findChunk(sentence, card.chunk);
  let parts: string[] = [];
  if (hit) {
    const pre = hit.before.trim() ? hit.before.trim().split(/\s+/) : [];
    // Keep the chunk (plus any punctuation glued to it) as one 意群 tile.
    const m = hit.after.match(/^(\S*)(.*)$/s);
    const glue = m ? m[1] : "";
    const rest = m ? m[2].trim() : "";
    parts = [...pre, hit.match + glue, ...(rest ? rest.split(/\s+/) : [])];
  } else {
    parts = sentence.split(/\s+/);
  }
  if (parts.length < 3) return null;
  while (parts.length > 12) {
    const merged: string[] = [];
    for (let i = 0; i < parts.length; i += 2) merged.push(parts.slice(i, i + 2).join(" "));
    parts = merged;
  }
  const tiles = parts.map((text, i) => ({ id: `t${i}`, text }));
  let shuffled = shuffle(tiles);
  if (shuffled.every((t, i) => t.id === tiles[i].id)) shuffled = [...tiles].reverse();
  return { tiles: shuffled, solution: parts };
}

const isVocab = (c: Card) => c.source === "vocab";

/** Distractor pool: vocab words compete with vocab words, chunks with chunks (fallback to the other kind). */
function distractorPool(card: Card, pool: Card[]): Card[] {
  const others = pool.filter((c) => c.id !== card.id && norm(c.chunk) !== norm(card.chunk));
  const same = others.filter((c) => isVocab(c) === isVocab(card));
  return same.length >= 3 ? same : [...same, ...others.filter((c) => isVocab(c) !== isVocab(card))];
}

function available(card: Card, pool: Card[]): QType[] {
  const out: QType[] = [];
  const others = distractorPool(card, pool);
  if (isVocab(card)) {
    if (card.meaning && others.some((c) => c.meaning && c.meaning !== card.meaning)) out.push("meaning");
    if (findChunk(card.example, card.chunk) && others.length >= 1) out.push("cloze");
    if (!out.length) out.push(card.example ? "shadow" : "output");
    return out;
  }
  if (findChunk(card.example, card.chunk) && others.length >= 1) out.push("cloze");
  if (card.example && card.example.split(/\s+/).length >= 3) out.push("wordbank");
  if (card.example) out.push("shadow");
  out.push("output");
  return out;
}

export function makeQuestion(card: Card, type: QType, pool: Card[], quizzes: Quiz[], retry = false): Question {
  const q: Question = { uid: `${card.id}-${type}-${Math.random().toString(36).slice(2, 8)}`, type, card, retry };
  if (type === "cloze") {
    const hit = findChunk(card.example, card.chunk)!;
    const distractors = shuffle(Array.from(new Set(distractorPool(card, pool).map((c) => c.chunk)))).slice(0, 3);
    q.before = hit.before;
    q.after = hit.after;
    q.blank = hit.match;
    q.options = shuffle([hit.match, ...distractors]);
  } else if (type === "wordbank") {
    const t = buildTiles(card)!;
    q.tiles = t.tiles;
    q.solution = t.solution;
  } else if (type === "meaning") {
    const wrong = Array.from(
      new Set(shuffle(distractorPool(card, pool).map((c) => c.meaning).filter((m) => m && m !== card.meaning))),
    ).slice(0, 3);
    q.meanings = shuffle([card.meaning, ...wrong]);
  } else if (type === "output") {
    q.quiz = quizzes.find((z) => norm(z.target) === norm(card.chunk));
  }
  return q;
}

/** Smart mix: rotate through question types so neighbours differ. */
export function buildQueue(cards: Card[], pool: Card[], quizzes: Quiz[]): Question[] {
  return cards.map((card, i) => {
    const avail = available(card, pool);
    if (isVocab(card)) {
      // New words: recognise the meaning first; reviewed words alternate with in-context cloze.
      const vt = (card.review_count === 0 || i % 2 === 0 ? ["meaning", "cloze"] : ["cloze", "meaning"]).find((t) => avail.includes(t as QType));
      return makeQuestion(card, (vt ?? avail[0]) as QType, pool, quizzes);
    }
    const pref = ORDER.slice(i % 4).concat(ORDER.slice(0, i % 4));
    // Fresh cards start with recognition (cloze/wordbank) before production.
    const order = card.review_count === 0 && i % 2 === 0 ? ["cloze", "wordbank", ...pref] : pref;
    const type = (order.find((t) => avail.includes(t as QType)) ?? "output") as QType;
    return makeQuestion(card, type, pool, quizzes);
  });
}

/** Wrong answers come back at the end of the session — as a different exercise when possible. */
export function retryQuestion(prev: Question, pool: Card[], quizzes: Quiz[]): Question {
  const avail = available(prev.card, pool).filter((t) => t !== "output" || prev.type === "output");
  const recog = avail.filter((t) => t === "cloze" || t === "wordbank" || t === "meaning");
  const choices = (recog.length ? recog : avail).filter((t) => t !== prev.type);
  const type = choices[0] ?? prev.type;
  return makeQuestion(prev.card, type, pool, quizzes, true);
}
