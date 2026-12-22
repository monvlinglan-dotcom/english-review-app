import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getGasUrl, gasConfigured, setGasUrl } from "@/lib/config";
import { lookupWord } from "@/lib/dict";
import * as db from "@/lib/localdb";
import { deleteVocab, pullState, syncDocument, upsertVocab } from "@/lib/gas";
import type { Backup, CardUpdate, DictEntry, ImportResult, Settings, SettingsUpdate, VocabCreate } from "@/lib/types";

export const TZ = db.TZ;
export const cleanWord = db.cleanWord;

export function errMsg(e: unknown, fallback = "操作失败，请稍后再试"): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

const syncUrl = () => (gasConfigured(getGasUrl()) ? getGasUrl() : "");

async function readSettings(): Promise<Settings> {
  await db.ready();
  const s = db.getState();
  return {
    sync_url: gasConfigured(getGasUrl()) ? getGasUrl() : "",
    session_size: s.session_size,
    last_sync_at: s.last_sync_at,
    last_sync_date: s.last_sync_date,
    last_sync_error: s.last_sync_error,
  };
}

export const useDashboard = () => useQuery({ queryKey: ["dashboard"], queryFn: () => db.getDashboard(syncUrl()) });
export const useCards = () => useQuery({ queryKey: ["cards"], queryFn: db.listCards });
export const useSentences = () => useQuery({ queryKey: ["sentences"], queryFn: db.listSentences });
export const useDays = () => useQuery({ queryKey: ["days"], queryFn: db.listDays });
export const useQuizzes = () => useQuery({ queryKey: ["quizzes"], queryFn: db.listQuizzes });
export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: readSettings });

export const ALL_KEYS = ["dashboard", "cards", "sentences", "days", "quizzes", "settings", "vocab", "lesson-progress"];
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    for (const k of ALL_KEYS) qc.invalidateQueries({ queryKey: [k] });
  };
}

export function importSummary(r: ImportResult): string {
  const added = r.new_cards + r.new_sentences + r.new_quizzes;
  if (!added) return `已是最新：${r.days_found} 天内容均已入库，学习进度保持不变`;
  return `新增 ${r.new_cards} 个语块 · ${r.new_sentences} 句跟读 · ${r.new_quizzes} 道造句题`;
}

/** 一键同步: pull cloud progress + vocab (getState), then fetch the review document text. */
export function useSync() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (auto: boolean) => {
      if (!auto) await pullState();
      return syncDocument(auto);
    },
    onSuccess: (r, auto) => {
      invalidate();
      if (!auto || r.new_cards + r.new_sentences + r.new_quizzes > 0) toast.success(`同步完成 · ${importSummary(r)}`);
    },
    onError: (e, auto) => {
      invalidate();
      if (!auto) toast.error(errMsg(e, "同步失败，请检查链接"));
    },
  });
}

export function useImport() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (text: string) => db.importText(text),
    onSuccess: (r) => {
      invalidate();
      toast.success(`解析成功 · ${importSummary(r)}`);
    },
    onError: (e) => toast.error(errMsg(e, "解析失败，请检查格式")),
  });
}

export function useSaveSettings() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (s: SettingsUpdate) => {
      const url = s.sync_url.trim();
      if (url && !url.startsWith("https://")) throw new Error("同步链接需以 https:// 开头");
      const changed = url !== syncUrl();
      if (changed) setGasUrl(url);
      await db.setSessionSize(s.session_size);
      if (changed && url) await pullState(); // first contact: merge cloud ↔ this device
      return readSettings();
    },
    onSuccess: invalidate,
    onError: (e) => toast.error(errMsg(e)),
  });
}

export function useUpdateCard() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CardUpdate }) => db.updateCard(id, body),
    onSuccess: () => {
      invalidate();
      toast.success("已保存");
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}

export function useDeleteCard() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: string) => db.deleteCard(id),
    onSuccess: () => {
      invalidate();
      toast.success("已删除该语块");
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}

export function useDeleteSentence() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: (id: string) => db.deleteSentence(id),
    onSuccess: invalidate,
    onError: (e) => toast.error(errMsg(e)),
  });
}

export function useMarkSentence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, fluent }: { id: string; fluent: boolean }) => db.markSentence(id, fluent),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sentences"] }),
  });
}

export const fetchBackup = () => db.exportBackup(syncUrl());

export function useRestore() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (b: Backup) => {
      const r = await db.restoreBackup(b);
      for (const v of db.getState().vocab) upsertVocab(v);
      return r;
    },
    onSuccess: (r) => {
      invalidate();
      toast.success(`已恢复 ${r.cards} 个语块、${r.sentences} 句跟读`);
    },
    onError: (e) => toast.error(errMsg(e, "备份文件格式不正确")),
  });
}

/* ---------- word lookup (localStorage cache) + vocabulary book ---------- */
const DICT_KEY = "duo-dict:";

export async function fetchWord(word: string): Promise<DictEntry> {
  const w = cleanWord(word);
  const hit = localStorage.getItem(DICT_KEY + w);
  if (hit) {
    try {
      return JSON.parse(hit) as DictEntry;
    } catch {
      localStorage.removeItem(DICT_KEY + w);
    }
  }
  const entry = await lookupWord(w);
  try {
    localStorage.setItem(DICT_KEY + w, JSON.stringify(entry));
  } catch {
    /* storage full — ignore */
  }
  return entry;
}

export const useWord = (word: string, enabled: boolean) =>
  useQuery({
    queryKey: ["dict", cleanWord(word)],
    queryFn: () => fetchWord(word),
    enabled,
    staleTime: Infinity,
    retry: 0,
  });

export const useVocab = () => useQuery({ queryKey: ["vocab"], queryFn: db.listVocab });

export function useToggleVocab() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ item, remove }: { item: VocabCreate; remove: boolean }): Promise<unknown> => {
      if (remove) {
        await db.removeVocab(item.word);
        deleteVocab(cleanWord(item.word));
        return null;
      }
      const v = await db.addVocab(item);
      upsertVocab(v);
      return v;
    },
    onSuccess: (_r, { item, remove }) => {
      qc.invalidateQueries({ queryKey: ["vocab"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(remove ? `已将 ${item.word} 移出生词本` : `已加入生词本：${item.word}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}

/* ---------- resumable round (退出续练) ---------- */
export const useLessonProgress = () => useQuery({ queryKey: ["lesson-progress"], queryFn: db.getProgress });

export function useDiscardProgress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => db.discardProgress(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["lesson-progress"] }),
    onError: (e) => toast.error(errMsg(e)),
  });
}
