/**
 * Local-first data layer. The whole app state lives in localStorage (instant, offline) and is
 * mirrored to the user's Google Apps Script Web App by lib/gas.ts. No backend required.
 */
import { getGasUrl, gasConfigured, setGasUrl } from "@/lib/config";
import { DEMO_DOC } from "@/lib/demoDoc";
import { normKey, parseDocument, type ParsedDay } from "@/lib/parser";
import {
  MASTERED_LEVEL,
  type Backup,
  type Card,
  type CardUpdate,
  type CompleteResult,
  type Dashboard,
  type Day,
  type ImportResult,
  type Lesson,
  type LessonProgress,
  type LessonProgressSave,
  type Quiz,
  type RestoreResult,
  type Sentence,
  type Settings,
  type Stats,
  type VocabCreate,
  type VocabItem,
} from "@/lib/types";

export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
const STATE_KEY = "duo-state-v1";
const INTERVALS = [1, 2, 4, 7, 14, 30];
export const VOCAB_PREFIX = "vocab:";

export interface SessionState extends LessonProgress {
  active: boolean;
}

export interface LocalState {
  version: 1;
  cards: Card[];
  sentences: Sentence[];
  quizzes: Quiz[];
  days: Day[];
  deleted: string[]; // tombstones "card:<key>" / "sentence:<key>" — sync never re-adds them
  vocab: VocabItem[];
  vocab_deleted: Record<string, string>; // word → deletedAt (re-adding later wins)
  stats: Stats;
  session: SessionState | null;
  session_size: number;
  last_sync_at: string | null;
  last_sync_date: string | null;
  last_sync_error: string | null;
  updated_at: string;
}

export class UserError extends Error {}

/* ---------- dates (anchored to the device's timezone) ---------- */
export const nowIso = () => new Date().toISOString();
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const emptyStats = (): Stats => ({
  streak: 0,
  best_streak: 0,
  last_complete_date: null,
  total_sessions: 0,
  total_xp: 0,
  history: [],
  updated_at: null,
});

function emptyState(): LocalState {
  return {
    version: 1,
    cards: [],
    sentences: [],
    quizzes: [],
    days: [],
    deleted: [],
    vocab: [],
    vocab_deleted: {},
    stats: emptyStats(),
    session: null,
    session_size: 8,
    last_sync_at: null,
    last_sync_date: null,
    last_sync_error: null,
    updated_at: nowIso(),
  };
}

/* ---------- persistence + change notification ---------- */
let state: LocalState | null = null;
type Listener = (kind: "progress" | "meta") => void;
const listeners = new Set<Listener>();
export const onStateChange = (l: Listener) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function load(): LocalState | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    return raw ? ({ ...emptyState(), ...JSON.parse(raw) } as LocalState) : null;
  } catch {
    return null;
  }
}

/** Write-through: every change lands in localStorage first, then listeners (cloud push) fire. */
export function commit(next: LocalState, kind: "progress" | "meta" = "progress"): void {
  if (kind === "progress") next.updated_at = nowIso();
  state = next;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  } catch {
    /* quota exceeded — keep in memory */
  }
  for (const l of listeners) l(kind);
}

export function getState(): LocalState {
  if (!state) state = load() ?? emptyState();
  return state;
}
const clone = (): LocalState => structuredClone(getState());

/* ---------- first open: migrate old cloud DB once, else seed the demo day ---------- */
const MIGRATED_KEY = "duo-migrated-v1";
let readyPromise: Promise<void> | null = null;

async function tryMigrateFromServer(): Promise<LocalState | null> {
  try {
    const r = await fetch("/api/backup", { headers: { Accept: "application/json" } });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("application/json")) return null;
    const b = (await r.json()) as Backup & { settings?: Partial<Settings> };
    if (!Array.isArray(b.cards)) return null;
    const s = backupToState(b);
    const oldUrl = b.settings?.sync_url ?? "";
    if (oldUrl.startsWith("https://") && !gasConfigured(getGasUrl())) setGasUrl(oldUrl);
    const old = (await fetch("/api/lesson/progress?tz=" + encodeURIComponent(TZ)).then((x) => (x.ok ? x.json() : null)).catch(() => null)) as
      | LessonProgress
      | null;
    if (old && old.date === todayIso()) s.session = { ...old, active: true };
    return s;
  } catch {
    return null;
  }
}

export function ready(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const existing = load();
      if (existing) {
        state = existing;
        return;
      }
      let s: LocalState | null = null;
      if (!localStorage.getItem(MIGRATED_KEY)) s = await tryMigrateFromServer();
      localStorage.setItem(MIGRATED_KEY, nowIso());
      if (!s) {
        s = emptyState();
        mergeDays(s, parseDocument(DEMO_DOC), todayIso());
      }
      commit(s);
    })();
  }
  return readyPromise;
}

/* ---------- incremental merge of parsed document days ---------- */
function mergeDays(s: LocalState, days: ParsedDay[], today: string): ImportResult {
  const res: ImportResult = { days_found: days.length, new_days: 0, new_cards: 0, new_sentences: 0, new_quizzes: 0, skipped: 0, dates: [] };
  const dead = new Set(s.deleted);
  for (const d of days) {
    res.dates.push(d.date);
    const day = s.days.find((x) => x.date === d.date);
    if (!day) {
      s.days.push({ date: d.date, topic: d.topic, warmup: d.warmup.join("\n") });
      res.new_days++;
    } else if (d.warmup.length && !day.warmup) day.warmup = d.warmup.join("\n");

    for (const c of d.chunks) {
      const key = normKey(c.chunk);
      if (!key) continue;
      if (dead.has("card:" + key)) {
        res.skipped++;
        continue;
      }
      const ex = s.cards.find((x) => x.key === key);
      if (ex) {
        // Only fill blanks — never touch SRS progress of existing cards.
        if (c.meaning && !ex.meaning) ex.meaning = c.meaning;
        if (c.example && !ex.example) ex.example = c.example;
        if (c.original && !ex.original) ex.original = c.original;
        res.skipped++;
        continue;
      }
      s.cards.push({
        id: uid(),
        key,
        chunk: c.chunk,
        meaning: c.meaning,
        example: c.example,
        original: c.original,
        source: c.source,
        phonetic: "",
        date: d.date,
        topic: d.topic,
        level: 0,
        next_review_date: today, // 今日必练 (New)
        error_count: 0,
        review_count: 0,
        correct_count: 0,
        last_reviewed_at: null,
        last_reviewed_date: null,
        last_wrong_date: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
      res.new_cards++;
    }
    d.sentences.forEach((text, i) => {
      const key = normKey(text);
      if (!key) return;
      if (s.sentences.some((x) => x.key === key) || dead.has("sentence:" + key)) {
        res.skipped++;
        return;
      }
      s.sentences.push({ id: uid(), key, text, date: d.date, topic: d.topic, order: i, fluent_count: 0, practice_count: 0 });
      res.new_sentences++;
    });
    for (const q of d.quizzes) {
      const key = normKey(q.prompt) + "|" + normKey(q.target);
      if (s.quizzes.some((x) => x.key === key)) {
        res.skipped++;
        continue;
      }
      s.quizzes.push({ id: uid(), key, prompt: q.prompt, target: q.target, date: d.date, topic: d.topic });
      res.new_quizzes++;
    }
  }
  return res;
}

export async function importText(text: string): Promise<ImportResult> {
  await ready();
  const s = clone();
  const res = mergeDays(s, parseDocument(text), todayIso());
  if (res.days_found === 0) throw new UserError("没有识别到日期行，请确认格式为「# YYYY-MM-DD｜主题」");
  commit(s);
  return res;
}

/** Called by the doc sync after fetching the Google Doc text. */
export function recordSync(text: string | null, error: string | null): ImportResult | null {
  const s = clone();
  if (error !== null) {
    s.last_sync_error = error;
    commit(s, "meta");
    return null;
  }
  const res = mergeDays(s, parseDocument(text ?? ""), todayIso());
  s.last_sync_at = nowIso();
  s.last_sync_date = todayIso();
  s.last_sync_error = res.days_found ? null : "文档里没有识别到日期行「# YYYY-MM-DD｜主题」";
  commit(s);
  return res;
}

/* ---------- reads ---------- */
const byDateDesc = <T extends { date: string }>(a: T, b: T) => b.date.localeCompare(a.date);

export async function listCards(): Promise<Card[]> {
  await ready();
  return [...getState().cards].sort((a, b) => byDateDesc(a, b) || a.created_at.localeCompare(b.created_at));
}
export async function listSentences(): Promise<Sentence[]> {
  await ready();
  return [...getState().sentences].sort((a, b) => byDateDesc(a, b) || a.order - b.order);
}
export async function listQuizzes(): Promise<Quiz[]> {
  await ready();
  return [...getState().quizzes].sort(byDateDesc);
}
export async function listDays(): Promise<Day[]> {
  await ready();
  return [...getState().days].sort(byDateDesc);
}
export async function listVocab(): Promise<VocabItem[]> {
  await ready();
  return [...getState().vocab].sort((a, b) => b.added_at.localeCompare(a.added_at));
}

export function effectiveStreak(st: Stats, today: string): number {
  return st.last_complete_date === today || st.last_complete_date === addDays(today, -1) ? st.streak : 0;
}

const isDue = (next: string | null | undefined, today: string) => !next || next <= today;

export async function getDashboard(syncUrl: string): Promise<Dashboard> {
  await ready();
  const s = getState();
  const today = todayIso();
  const done = new Set(s.stats.history.map((h) => h.date));
  const vocabDue = s.vocab.filter((v) => isDue(v.next_review_date, today)).length;
  return {
    today,
    streak: effectiveStreak(s.stats, today),
    best_streak: s.stats.best_streak,
    today_completed: s.stats.last_complete_date === today,
    due_count: s.cards.filter((c) => c.next_review_date <= today).length + vocabDue,
    new_count: s.cards.filter((c) => c.review_count === 0).length,
    done_today:
      s.cards.filter((c) => c.last_reviewed_date === today).length + s.vocab.filter((v) => v.last_reviewed_date === today).length,
    mastered_count: s.cards.filter((c) => c.level >= MASTERED_LEVEL).length,
    total_cards: s.cards.length,
    total_sentences: s.sentences.length,
    session_size: s.session_size,
    sync_url_set: !!syncUrl,
    last_sync_at: s.last_sync_at,
    last_sync_date: s.last_sync_date,
    total_xp: s.stats.total_xp,
    week: Array.from({ length: 7 }, (_, i) => done.has(addDays(today, i - 6))),
    vocab_due: vocabDue,
    vocab_total: s.vocab.length,
  };
}

/* ---------- lesson building + SRS ---------- */
function vocabToCard(v: VocabItem, today: string): Card {
  return {
    id: VOCAB_PREFIX + v.word,
    key: v.word,
    chunk: v.word,
    meaning: v.meaning,
    example: v.source_sentence,
    original: "",
    source: "vocab",
    phonetic: v.phonetic,
    date: (v.added_at || today).slice(0, 10),
    topic: "生词本",
    level: v.level,
    next_review_date: v.next_review_date || today,
    error_count: v.error_count,
    review_count: v.review_count,
    correct_count: v.correct_count,
    last_reviewed_at: v.last_reviewed_at,
    last_reviewed_date: v.last_reviewed_date,
    last_wrong_date: v.last_wrong_date,
    created_at: v.added_at,
  };
}

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

export async function buildLesson(extraRequested: boolean): Promise<Lesson> {
  await ready();
  const s = getState();
  const today = todayIso();
  const size = Math.max(3, Math.min(s.session_size, 30));
  const vocabCards = s.vocab.map((v) => vocabToCard(v, today));
  let picked: Card[] = [];
  let extra = extraRequested;
  if (!extra) {
    const due = s.cards.filter((c) => c.next_review_date <= today);
    const old = due.filter((c) => c.review_count > 0).sort((a, b) => a.next_review_date.localeCompare(b.next_review_date) || a.level - b.level);
    const fresh = due.filter((c) => c.review_count === 0).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
    const dueVocab = vocabCards
      .filter((v) => v.next_review_date <= today)
      .sort((a, b) => a.next_review_date.localeCompare(b.next_review_date) || a.created_at.localeCompare(b.created_at));
    const nVocab = dueVocab.length ? Math.min(dueVocab.length, Math.max(2, Math.floor(size / 4))) : 0;
    const slots = size - nVocab;
    const nNew = Math.min(fresh.length, Math.max(slots - old.length, fresh.length ? Math.floor(slots / 2) : 0));
    const chunks = [...old.slice(0, slots - nNew), ...fresh.slice(0, nNew)].slice(0, slots);
    picked = [...chunks, ...dueVocab.slice(0, size - chunks.length)];
  }
  if (!picked.length) {
    extra = true;
    picked = shuffle([...s.cards, ...vocabCards])
      .sort((a, b) => a.level - b.level || (a.last_reviewed_at ?? "").localeCompare(b.last_reviewed_at ?? ""))
      .slice(0, size);
  }
  return { today, extra, cards: shuffle(picked), pool: [...s.cards, ...vocabCards], quizzes: [...s.quizzes] };
}

type SrsFields = Pick<
  Card,
  "level" | "next_review_date" | "error_count" | "review_count" | "correct_count" | "last_reviewed_at" | "last_reviewed_date" | "last_wrong_date"
>;

/** Simplified SM-2: correct → next interval by level, level+1; wrong → level 0, review tomorrow. */
function applyAnswer(c: SrsFields, correct: boolean, today: string, extra: boolean): Partial<SrsFields> {
  const base = { last_reviewed_at: nowIso(), last_reviewed_date: today, review_count: c.review_count + 1 };
  if (!correct) {
    return { ...base, level: 0, next_review_date: addDays(today, 1), error_count: c.error_count + 1, last_wrong_date: today };
  }
  if (extra) return base; // bonus practice never fast-forwards the schedule
  if (c.last_wrong_date === today) return { ...base, next_review_date: addDays(today, 1), correct_count: c.correct_count + 1 };
  return {
    ...base,
    level: Math.min(c.level + 1, 5),
    next_review_date: addDays(today, INTERVALS[Math.min(c.level, 5)]),
    correct_count: c.correct_count + 1,
  };
}

/** Returns the updated vocab item when a vocab-book word was answered (so the caller can upsert it). */
export async function answerCard(cardId: string, correct: boolean, extra: boolean): Promise<{ card: Card; vocab: VocabItem | null }> {
  await ready();
  const s = clone();
  const today = todayIso();
  if (cardId.startsWith(VOCAB_PREFIX)) {
    const v = s.vocab.find((x) => x.word === cardId.slice(VOCAB_PREFIX.length));
    if (!v) throw new UserError("生词不存在");
    const srs = { ...vocabToCard(v, today) };
    Object.assign(v, applyAnswer(srs, correct, today, extra), { updated_at: nowIso() });
    commit(s);
    return { card: vocabToCard(v, today), vocab: v };
  }
  const c = s.cards.find((x) => x.id === cardId);
  if (!c) throw new UserError("词卡不存在");
  Object.assign(c, applyAnswer(c, correct, today, extra), { updated_at: nowIso() });
  commit(s);
  return { card: c, vocab: null };
}

/** Recompute streak from the set of completed dates (robust when two devices merge history). */
function streakFromDates(dates: Set<string>, last: string | null): number {
  if (!last) return 0;
  let n = 0;
  let d = last;
  while (dates.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export async function completeRound(b: { correct: number; total: number; duration_sec: number }): Promise<CompleteResult> {
  await ready();
  const s = clone();
  const today = todayIso();
  const st = s.stats;
  const extended = st.last_complete_date !== today;
  const xp = b.correct * 10 + (b.total && b.correct === b.total ? 5 : 0);
  st.history = [...st.history.slice(-199), { date: today, correct: b.correct, total: b.total, xp, duration_sec: b.duration_sec }];
  if (extended) st.streak = st.last_complete_date === addDays(today, -1) ? st.streak + 1 : 1;
  st.last_complete_date = today;
  st.best_streak = Math.max(st.best_streak, st.streak);
  st.total_sessions += 1;
  st.total_xp += xp;
  st.updated_at = nowIso();
  if (s.session) s.session = { ...s.session, active: false, updated_at: nowIso() };
  commit(s);
  return {
    streak: st.streak,
    best_streak: st.best_streak,
    streak_extended: extended,
    xp,
    total_xp: st.total_xp,
    mastered_count: s.cards.filter((c) => c.level >= MASTERED_LEVEL).length,
  };
}
export { streakFromDates };

/* ---------- resumable round (退出续练) ---------- */
export async function getProgress(): Promise<LessonProgress | null> {
  await ready();
  const p = getState().session;
  if (!p || !p.active || p.date !== todayIso()) return null; // previous-day rounds are stale
  const { active: _a, ...rest } = p;
  void _a;
  return rest;
}
export async function saveProgress(b: Omit<LessonProgressSave, "tz">): Promise<void> {
  await ready();
  const s = clone();
  s.session = { ...b, date: todayIso(), updated_at: nowIso(), active: true };
  commit(s);
}
export async function discardProgress(): Promise<void> {
  await ready();
  const s = clone();
  if (s.session) s.session = { ...s.session, active: false, updated_at: nowIso() };
  commit(s);
}

/* ---------- library edits ---------- */
export async function updateCard(id: string, body: CardUpdate): Promise<Card> {
  await ready();
  const s = clone();
  const c = s.cards.find((x) => x.id === id);
  if (!c) throw new UserError("词卡不存在");
  const nk = normKey(body.chunk);
  if (nk !== c.key && s.cards.some((x) => x.key === nk && x.id !== id)) throw new UserError("已存在相同的语块");
  Object.assign(c, body, { updated_at: nowIso() }); // `key` stays the document-origin key
  commit(s);
  return c;
}
export async function deleteCard(id: string): Promise<void> {
  await ready();
  const s = clone();
  const c = s.cards.find((x) => x.id === id);
  if (!c) throw new UserError("词卡不存在");
  s.cards = s.cards.filter((x) => x.id !== id);
  if (!s.deleted.includes("card:" + c.key)) s.deleted.push("card:" + c.key);
  commit(s);
}
export async function deleteSentence(id: string): Promise<void> {
  await ready();
  const s = clone();
  const x = s.sentences.find((y) => y.id === id);
  if (!x) throw new UserError("句子不存在");
  s.sentences = s.sentences.filter((y) => y.id !== id);
  if (!s.deleted.includes("sentence:" + x.key)) s.deleted.push("sentence:" + x.key);
  commit(s);
}
export async function markSentence(id: string, fluent: boolean): Promise<void> {
  await ready();
  const s = clone();
  const x = s.sentences.find((y) => y.id === id);
  if (!x) throw new UserError("句子不存在");
  x.practice_count += 1;
  if (fluent) x.fluent_count += 1;
  commit(s);
}
export async function setSessionSize(n: number): Promise<void> {
  await ready();
  const s = clone();
  s.session_size = Math.max(3, Math.min(n, 30));
  commit(s);
}

/* ---------- vocabulary book ---------- */
export const cleanWord = (w: string) =>
  w.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");

export async function addVocab(item: VocabCreate): Promise<VocabItem> {
  await ready();
  const s = clone();
  const w = cleanWord(item.word);
  if (!w) throw new UserError("单词不能为空");
  const ex = s.vocab.find((v) => v.word === w);
  if (ex) return ex;
  const v: VocabItem = {
    word: w,
    phonetic: item.phonetic,
    meaning: item.meaning,
    source_sentence: item.source_sentence,
    added_at: nowIso(),
    level: 0,
    next_review_date: todayIso(), // 今日必练 (New)
    error_count: 0,
    review_count: 0,
    correct_count: 0,
    last_reviewed_at: null,
    last_reviewed_date: null,
    last_wrong_date: null,
    updated_at: nowIso(),
  };
  s.vocab.push(v);
  commit(s);
  return v;
}
export async function removeVocab(word: string): Promise<void> {
  await ready();
  const s = clone();
  const w = cleanWord(word);
  if (!s.vocab.some((v) => v.word === w)) throw new UserError("生词本里没有这个词");
  s.vocab = s.vocab.filter((v) => v.word !== w);
  s.vocab_deleted = { ...s.vocab_deleted, [w]: nowIso() };
  commit(s);
}

/* ---------- JSON backup ---------- */
export async function exportBackup(syncUrl: string): Promise<Backup> {
  await ready();
  const s = getState();
  return {
    version: 2,
    exported_at: nowIso(),
    cards: s.cards,
    sentences: s.sentences,
    quizzes: s.quizzes,
    days: s.days,
    stats: s.stats,
    settings: { sync_url: syncUrl, session_size: s.session_size, last_sync_at: s.last_sync_at, last_sync_date: s.last_sync_date, last_sync_error: null },
    vocab: s.vocab,
  };
}

function backupToState(b: Backup & { settings?: Partial<Settings> }): LocalState {
  const s = emptyState();
  s.cards = b.cards.map((c) => ({ ...c, phonetic: c.phonetic ?? "", updated_at: c.updated_at ?? c.last_reviewed_at ?? c.created_at }));
  s.sentences = b.sentences ?? [];
  s.quizzes = b.quizzes ?? [];
  s.days = b.days ?? [];
  s.stats = { ...emptyStats(), ...(b.stats ?? {}), updated_at: nowIso() };
  s.vocab = (b.vocab ?? []).map((v) => ({ ...v, updated_at: v.updated_at ?? nowIso() }));
  s.session_size = b.settings?.session_size ?? 8;
  s.last_sync_at = b.settings?.last_sync_at ?? null;
  s.last_sync_date = b.settings?.last_sync_date ?? null;
  return s;
}

export async function restoreBackup(b: Backup): Promise<RestoreResult> {
  await ready();
  if (!Array.isArray(b.cards)) throw new UserError("备份文件格式不正确");
  const s = backupToState(b);
  if (b.vocab == null) s.vocab = getState().vocab;
  commit(s);
  return { cards: s.cards.length, sentences: s.sentences.length, quizzes: s.quizzes.length };
}
