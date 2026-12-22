/**
 * Cloud sync with the user's Google Apps Script Web App.
 *  - GET  ${GAS_URL}?action=getState → { ok, progress, vocab }   (pull + merge on start / 同步)
 *  - POST { action: "saveProgress", progress }                     (debounced 1.5s after any change)
 *  - POST { action: "upsertVocab", item } / { action: "deleteVocab", word }  (outbox, retried)
 *  - GET  ${GAS_URL} (no action) → review document text            (每日复盘原文同步)
 * POSTs use Content-Type text/plain so the browser sends a "simple request" (no CORS preflight).
 * Every change is written to localStorage first; network failures silently fall back to local mode.
 */
import { useSyncExternalStore } from "react";
import { gasConfigured, getGasUrl } from "@/lib/config";
import {
  commit,
  emptyStats,
  getState,
  nowIso,
  onStateChange,
  ready,
  recordSync,
  streakFromDates,
  todayIso,
  type LocalState,
  type SessionState,
} from "@/lib/localdb";
import type { Card, Day, ImportResult, Quiz, Sentence, SessionRecord, Stats, VocabItem } from "@/lib/types";

/* ---------- wire formats ---------- */
export interface CloudProgress {
  version: 1;
  updatedAt: string;
  cards: Card[];
  sentences: Sentence[];
  quizzes: Quiz[];
  days: Day[];
  deleted: string[];
  vocabDeleted: Record<string, string>;
  stats: Stats;
  session: SessionState | null;
  sessionSize: number;
}

export interface CloudVocab {
  word: string;
  meaning: string;
  example: string;
  mastery: number;
  nextReview: string;
  phonetic?: string;
  addedAt?: string;
  errorCount?: number;
  reviewCount?: number;
  correctCount?: number;
  lastReviewedAt?: string | null;
  lastReviewedDate?: string | null;
  lastWrongDate?: string | null;
  updatedAt?: string;
}

type OutboxOp = { action: "upsertVocab"; item: CloudVocab } | { action: "deleteVocab"; word: string };

const toCloudVocab = (v: VocabItem): CloudVocab => ({
  word: v.word,
  meaning: v.meaning,
  example: v.source_sentence,
  mastery: v.level,
  nextReview: v.next_review_date ?? todayIso(),
  phonetic: v.phonetic,
  addedAt: v.added_at,
  errorCount: v.error_count,
  reviewCount: v.review_count,
  correctCount: v.correct_count,
  lastReviewedAt: v.last_reviewed_at,
  lastReviewedDate: v.last_reviewed_date,
  lastWrongDate: v.last_wrong_date,
  updatedAt: v.updated_at,
});

const fromCloudVocab = (c: CloudVocab): VocabItem => ({
  word: String(c.word).toLowerCase().trim(),
  meaning: c.meaning ?? "",
  source_sentence: c.example ?? "",
  phonetic: c.phonetic ?? "",
  added_at: c.addedAt || nowIso(),
  level: Math.max(0, Math.min(5, Number(c.mastery) || 0)),
  next_review_date: c.nextReview ? String(c.nextReview).slice(0, 10) : todayIso(),
  error_count: Number(c.errorCount) || 0,
  review_count: Number(c.reviewCount) || 0,
  correct_count: Number(c.correctCount) || 0,
  last_reviewed_at: c.lastReviewedAt ?? null,
  last_reviewed_date: c.lastReviewedDate ?? null,
  last_wrong_date: c.lastWrongDate ?? null,
  updated_at: c.updatedAt,
});

function toCloudProgress(s: LocalState): CloudProgress {
  return {
    version: 1,
    updatedAt: s.updated_at,
    cards: s.cards,
    sentences: s.sentences,
    quizzes: s.quizzes,
    days: s.days,
    deleted: s.deleted,
    vocabDeleted: s.vocab_deleted,
    stats: s.stats,
    session: s.session,
    sessionSize: s.session_size,
  };
}

/* ---------- status store (for the 离线/本地模式 pill) ---------- */
export type SyncMode = "local" | "syncing" | "online" | "offline";
export interface SyncStatus {
  mode: SyncMode;
  message: string | null;
  lastSyncedAt: string | null;
  pending: boolean;
}
let status: SyncStatus = { mode: gasConfigured(getGasUrl()) ? "syncing" : "local", message: null, lastSyncedAt: null, pending: false };
const statusListeners = new Set<() => void>();
function setStatus(p: Partial<SyncStatus>) {
  status = { ...status, ...p };
  for (const l of statusListeners) l();
}
export const useSyncStatus = () =>
  useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    () => status,
  );

/* ---------- transport ---------- */
const TIMEOUT = 20000;

async function gasGet(params: string): Promise<Response> {
  const url = getGasUrl();
  if (!gasConfigured(url)) throw new Error("未配置 Apps Script 链接");
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(url + (params ? (url.includes("?") ? "&" : "?") + params : ""), { signal: ctrl.signal, redirect: "follow" });
  } finally {
    window.clearTimeout(t);
  }
}

async function gasPost(body: unknown): Promise<unknown> {
  const url = getGasUrl();
  if (!gasConfigured(url)) throw new Error("未配置 Apps Script 链接");
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      redirect: "follow",
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (data && data.ok === false) throw new Error(data.error || "脚本返回失败");
    return data;
  } finally {
    window.clearTimeout(t);
  }
}

const offline = (e: unknown) =>
  setStatus({ mode: "offline", message: e instanceof Error && e.message ? e.message : "网络不可用", pending: true });

/* ---------- push: debounced saveProgress ---------- */
const DIRTY_KEY = "duo-gas-dirty";
const DEBOUNCE_MS = 1500;
let timer: number | undefined;
let pushing = false;

function markDirty() {
  localStorage.setItem(DIRTY_KEY, "1");
  if (!gasConfigured(getGasUrl())) return;
  setStatus({ pending: true });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flushProgress(), DEBOUNCE_MS);
}

export async function flushProgress(): Promise<void> {
  window.clearTimeout(timer);
  if (pushing || !localStorage.getItem(DIRTY_KEY) || !gasConfigured(getGasUrl())) return;
  pushing = true;
  const startedFrom = getState().updated_at;
  try {
    await gasPost({ action: "saveProgress", progress: toCloudProgress(getState()) });
    if (getState().updated_at === startedFrom) localStorage.removeItem(DIRTY_KEY);
    setStatus({ mode: "online", message: null, lastSyncedAt: nowIso(), pending: !!localStorage.getItem(DIRTY_KEY) || outbox().length > 0 });
  } catch (e) {
    offline(e);
  } finally {
    pushing = false;
  }
  if (localStorage.getItem(DIRTY_KEY) && status.mode === "online") markDirty(); // changed mid-flight
}

/* ---------- vocab outbox ---------- */
const OUTBOX_KEY = "duo-gas-outbox";
const outbox = (): OutboxOp[] => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]") as OutboxOp[];
  } catch {
    return [];
  }
};
const opWord = (o: OutboxOp) => (o.action === "upsertVocab" ? o.item.word : o.word);

function enqueue(op: OutboxOp) {
  const q = outbox().filter((o) => opWord(o) !== opWord(op)); // last op per word wins
  q.push(op);
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(q));
  void flushOutbox();
}

let flushingOutbox = false;
export async function flushOutbox(): Promise<void> {
  if (flushingOutbox || !gasConfigured(getGasUrl())) return;
  flushingOutbox = true;
  try {
    for (let op = outbox()[0]; op; op = outbox()[0]) {
      await gasPost(op);
      const rest = outbox();
      if (rest[0] && JSON.stringify(rest[0]) === JSON.stringify(op)) rest.shift();
      localStorage.setItem(OUTBOX_KEY, JSON.stringify(rest));
    }
    setStatus({ mode: "online", message: null, lastSyncedAt: nowIso(), pending: !!localStorage.getItem(DIRTY_KEY) });
  } catch (e) {
    offline(e);
  } finally {
    flushingOutbox = false;
  }
}

export const upsertVocab = (v: VocabItem) => enqueue({ action: "upsertVocab", item: toCloudVocab(v) });
export const deleteVocab = (word: string) => enqueue({ action: "deleteVocab", word });

/* ---------- pull + merge ---------- */
const stamp = (c: { updated_at?: string; last_reviewed_at?: string | null; created_at?: string }) =>
  c.updated_at || c.last_reviewed_at || c.created_at || "";

function mergeStats(a: Stats, b: Stats): Stats {
  const seen = new Set<string>();
  const history: SessionRecord[] = [];
  for (const h of [...a.history, ...b.history]) {
    const k = `${h.date}|${h.correct}|${h.total}|${h.xp}|${h.duration_sec}`;
    if (!seen.has(k)) {
      seen.add(k);
      history.push(h);
    }
  }
  history.sort((x, y) => x.date.localeCompare(y.date));
  const last = [a.last_complete_date, b.last_complete_date].filter(Boolean).sort().pop() ?? null;
  const computed = streakFromDates(new Set(history.map((h) => h.date)), last);
  const streak = Math.max(computed, a.last_complete_date === last ? a.streak : 0, b.last_complete_date === last ? b.streak : 0);
  return {
    streak,
    best_streak: Math.max(a.best_streak, b.best_streak, streak),
    last_complete_date: last,
    total_sessions: Math.max(a.total_sessions, b.total_sessions, history.length),
    total_xp: Math.max(a.total_xp, b.total_xp, history.reduce((n, h) => n + h.xp, 0)),
    history: history.slice(-200),
    updated_at: [a.updated_at, b.updated_at].filter(Boolean).sort().pop() ?? null,
  };
}

function unionBy<T>(local: T[], remote: T[], key: (x: T) => string, prefer: (l: T, r: T) => T): [T[], boolean] {
  const map = new Map(local.map((x) => [key(x), x]));
  let localAhead = false;
  const remoteKeys = new Set(remote.map(key));
  for (const r of remote) {
    const l = map.get(key(r));
    map.set(key(r), l ? prefer(l, r) : r);
    if (l && prefer(l, r) === l && JSON.stringify(l) !== JSON.stringify(r)) localAhead = true;
  }
  if (local.some((x) => !remoteKeys.has(key(x)))) localAhead = true;
  return [[...map.values()], localAhead];
}

/** Merge cloud state into local; returns whether local has anything the cloud lacks, plus vocab to upsert. */
function mergeRemote(local: LocalState, rp: Partial<CloudProgress> | null, rv: CloudVocab[] | null) {
  const s: LocalState = structuredClone(local);
  let ahead = !rp;
  if (rp) {
    const deleted = Array.from(new Set([...s.deleted, ...(rp.deleted ?? [])]));
    if (deleted.length !== (rp.deleted ?? []).length) ahead = true;
    const dead = new Set(deleted);
    const [cards, a1] = unionBy(s.cards, rp.cards ?? [], (c) => c.key, (l, r) => (stamp(r) > stamp(l) ? r : l));
    const [sentences, a2] = unionBy(s.sentences, rp.sentences ?? [], (x) => x.key, (l, r) =>
      r.practice_count > l.practice_count ? r : l,
    );
    const [quizzes, a3] = unionBy(s.quizzes, rp.quizzes ?? [], (x) => x.key, (l) => l);
    const [days, a4] = unionBy(s.days, rp.days ?? [], (x) => x.date, (l, r) => (l.warmup ? l : r));
    s.deleted = deleted;
    s.cards = cards.filter((c) => !dead.has("card:" + c.key));
    s.sentences = sentences.filter((x) => !dead.has("sentence:" + x.key));
    s.quizzes = quizzes;
    s.days = days;
    ahead ||= a1 || a2 || a3 || a4;

    const rs = { ...emptyStats(), ...(rp.stats ?? {}) };
    const ms = mergeStats(s.stats, rs);
    if (JSON.stringify(ms.history) !== JSON.stringify(rs.history) || ms.streak !== rs.streak) ahead = true;
    s.stats = ms;

    const rsess = rp.session ?? null;
    if (rsess && (!s.session || (rsess.updated_at ?? "") > (s.session.updated_at ?? ""))) s.session = rsess;
    else if (s.session && JSON.stringify(s.session) !== JSON.stringify(rsess)) ahead = true;

    if ((rp.updatedAt ?? "") > s.updated_at && rp.sessionSize) s.session_size = rp.sessionSize;
    for (const [w, t] of Object.entries(rp.vocabDeleted ?? {})) {
      if (!s.vocab_deleted[w] || t > s.vocab_deleted[w]) s.vocab_deleted[w] = t;
    }
    if (Object.keys(s.vocab_deleted).length !== Object.keys(rp.vocabDeleted ?? {}).length) ahead = true;
  }

  // Vocab: per word, newer updatedAt wins; scripts that drop extra fields fall back to the later nextReview.
  const pendingDel = new Set(outbox().filter((o) => o.action === "deleteVocab").map(opWord));
  const toPush: VocabItem[] = [];
  if (rv) {
    const map = new Map(s.vocab.map((v) => [v.word, v]));
    const remoteWords = new Set<string>();
    for (const c of rv) {
      if (!c || !c.word) continue;
      const r = fromCloudVocab(c);
      remoteWords.add(r.word);
      if (pendingDel.has(r.word)) continue;
      const l = map.get(r.word);
      if (!l) {
        map.set(r.word, r);
        continue;
      }
      const remoteNewer = r.updated_at && l.updated_at ? r.updated_at > l.updated_at : (r.next_review_date ?? "") > (l.next_review_date ?? "");
      if (remoteNewer) map.set(r.word, { ...l, ...r, phonetic: r.phonetic || l.phonetic, added_at: c.addedAt ? r.added_at : l.added_at });
      else if (coreDiffers(l, r)) toPush.push(l);
    }
    for (const v of map.values()) if (!remoteWords.has(v.word)) toPush.push(v);
    s.vocab = [...map.values()];
  }
  // Apply deletion tombstones (a later re-add has a newer updated_at/added_at and survives).
  s.vocab = s.vocab.filter((v) => {
    const t = s.vocab_deleted[v.word];
    return !t || (v.updated_at ?? v.added_at) > t;
  });
  const alive = new Set(s.vocab.map((v) => v.word));
  return { state: s, ahead, toPush: toPush.filter((v) => alive.has(v.word)) };
}

/** Only the fields every GAS script keeps (word, meaning, example, mastery, nextReview) decide a re-upload. */
function coreDiffers(l: VocabItem, r: VocabItem): boolean {
  return (
    l.meaning !== r.meaning ||
    l.source_sentence !== r.source_sentence ||
    l.level !== r.level ||
    (l.next_review_date ?? "") !== (r.next_review_date ?? "")
  );
}

let onMerged: (() => void) | null = null;
export const setOnRemoteMerged = (fn: () => void) => {
  onMerged = fn;
};

/** Pull ?action=getState, merge, then push whatever only this device has. Never throws. */
export async function pullState(): Promise<boolean> {
  await ready();
  if (!gasConfigured(getGasUrl())) {
    setStatus({ mode: "local", message: null, pending: false });
    return false;
  }
  setStatus({ mode: "syncing" });
  try {
    const r = await gasGet("action=getState");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const raw = await r.text();
    let data: { ok?: boolean; progress?: Partial<CloudProgress> | null; vocab?: CloudVocab[] | null; error?: string };
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("脚本没有返回 getState 的 JSON，请按设置页示例更新 Apps Script 并重新部署");
    }
    if (data.ok === false) throw new Error(data.error || "脚本返回失败");
    const progress = data.progress && typeof data.progress === "object" && Array.isArray(data.progress.cards) ? data.progress : null;
    const { state, ahead, toPush } = mergeRemote(getState(), progress, Array.isArray(data.vocab) ? data.vocab : []);
    commit(state, "meta");
    onMerged?.();
    for (const v of toPush) enqueue({ action: "upsertVocab", item: toCloudVocab(v) });
    if (ahead) localStorage.setItem(DIRTY_KEY, "1");
    setStatus({ mode: "online", message: null, lastSyncedAt: nowIso() });
    await Promise.all([flushProgress(), flushOutbox()]);
    return true;
  } catch (e) {
    offline(e);
    return false;
  }
}

/* ---------- 每日复盘原文 (same GAS link, no action) ---------- */
function extractText(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("{")) {
    try {
      const d = JSON.parse(s) as Record<string, unknown>;
      for (const k of ["text", "content", "body", "data"]) if (typeof d[k] === "string") return d[k] as string;
    } catch {
      /* not JSON */
    }
  }
  return raw;
}

export async function syncDocument(auto: boolean): Promise<ImportResult> {
  await ready();
  if (!gasConfigured(getGasUrl())) throw new Error("请先在设置页填写 Apps Script 同步链接");
  const empty: ImportResult = { days_found: 0, new_days: 0, new_cards: 0, new_sentences: 0, new_quizzes: 0, skipped: 0, dates: [] };
  if (auto && getState().last_sync_date === todayIso()) return empty;
  let text: string;
  try {
    const r = await gasGet("");
    if (!r.ok) throw new Error(`无法读取同步链接：HTTP ${r.status}`);
    text = await r.text();
    if (text.slice(0, 500).toLowerCase().includes("<html"))
      throw new Error("返回的是网页而不是文档文本，请确认 Apps Script 部署时“谁可以访问”设为“任何人”");
  } catch (e) {
    const msg = e instanceof Error && e.message && !e.message.startsWith("Failed") ? e.message : "无法读取同步链接，请检查网络";
    recordSync(null, msg);
    throw new Error(msg);
  }
  const res = recordSync(extractText(text), null)!;
  if (res.days_found === 0) throw new Error("文档里没有识别到日期行「# YYYY-MM-DD｜主题」");
  return res;
}

/* ---------- boot ---------- */
let started = false;
export function startCloudSync(): void {
  if (started) return;
  started = true;
  onStateChange((kind) => {
    if (kind === "progress") markDirty();
  });
  window.addEventListener("online", () => void pullState());
  void pullState();
}
