// App data types. Data lives in localStorage (lib/localdb.ts) and syncs to Google Apps Script (lib/gas.ts).
export type CardSource = "diagnosis" | "bonus" | "manual" | "vocab";

export interface Card {
  id: string;
  key: string;
  chunk: string;
  meaning: string;
  example: string;
  original: string;
  source: CardSource;
  phonetic: string;
  date: string;
  topic: string;
  level: number;
  next_review_date: string;
  error_count: number;
  review_count: number;
  correct_count: number;
  last_reviewed_at: string | null;
  last_reviewed_date: string | null;
  last_wrong_date: string | null;
  created_at: string;
  updated_at?: string;
}

export interface CardUpdate {
  chunk: string;
  meaning: string;
  example: string;
  original: string;
  topic: string;
}

export interface Sentence {
  id: string;
  key: string;
  text: string;
  date: string;
  topic: string;
  order: number;
  fluent_count: number;
  practice_count: number;
}

export interface Quiz {
  id: string;
  key: string;
  prompt: string;
  target: string;
  date: string;
  topic: string;
}

export interface Day {
  date: string;
  topic: string;
  warmup: string;
}

export interface ImportResult {
  days_found: number;
  new_days: number;
  new_cards: number;
  new_sentences: number;
  new_quizzes: number;
  skipped: number;
  dates: string[];
}

export interface Settings {
  sync_url: string;
  session_size: number;
  last_sync_at: string | null;
  last_sync_date: string | null;
  last_sync_error: string | null;
}

export interface SettingsUpdate {
  sync_url: string;
  session_size: number;
}

export interface SessionRecord {
  date: string;
  correct: number;
  total: number;
  xp: number;
  duration_sec: number;
}

export interface Stats {
  streak: number;
  best_streak: number;
  last_complete_date: string | null;
  total_sessions: number;
  total_xp: number;
  history: SessionRecord[];
  updated_at?: string | null;
}

export interface Dashboard {
  today: string;
  streak: number;
  best_streak: number;
  today_completed: boolean;
  due_count: number;
  new_count: number;
  done_today: number;
  mastered_count: number;
  total_cards: number;
  total_sentences: number;
  session_size: number;
  sync_url_set: boolean;
  last_sync_at: string | null;
  last_sync_date: string | null;
  total_xp: number;
  week: boolean[];
  vocab_due: number;
  vocab_total: number;
}

export interface Lesson {
  today: string;
  extra: boolean;
  cards: Card[];
  pool: Card[];
  quizzes: Quiz[];
}

export interface CompleteResult {
  streak: number;
  best_streak: number;
  streak_extended: boolean;
  xp: number;
  total_xp: number;
  mastered_count: number;
}

export interface Backup {
  version: number;
  exported_at: string | null;
  cards: Card[];
  sentences: Sentence[];
  quizzes: Quiz[];
  days: Day[];
  stats: Stats;
  settings: Settings;
  vocab?: VocabItem[] | null;
}

export interface DictEntry {
  word: string;
  lemma: string;
  phonetic: string;
  pos: string[];
  meaning: string;
  found: boolean;
}

export interface VocabItem {
  word: string;
  phonetic: string;
  meaning: string;
  source_sentence: string;
  added_at: string;
  level: number;
  next_review_date: string | null;
  error_count: number;
  review_count: number;
  correct_count: number;
  last_reviewed_at: string | null;
  last_reviewed_date: string | null;
  last_wrong_date: string | null;
  updated_at?: string;
}

export interface VocabCreate {
  word: string;
  phonetic: string;
  meaning: string;
  source_sentence: string;
}

export interface RestoreResult {
  cards: number;
  sentences: number;
  quizzes: number;
}

export const MASTERED_LEVEL = 3;

// Mirrors LessonProgress / LessonProgressSave. `queue` holds serialized lesson.ts Question objects.
export interface LessonProgress {
  date: string;
  lesson: Lesson;
  queue: Record<string, unknown>[];
  idx: number;
  done_ids: string[];
  wrong_ids: string[];
  combo: number;
  elapsed_sec: number;
  updated_at: string | null;
}

export interface LessonProgressSave {
  lesson: Lesson;
  queue: Record<string, unknown>[];
  idx: number;
  done_ids: string[];
  wrong_ids: string[];
  combo: number;
  elapsed_sec: number;
  tz: string;
}
