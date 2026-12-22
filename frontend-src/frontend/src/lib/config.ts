// Google Apps Script Web App URL — one link serves both the review document text (GET without
// action) and the learning-state API (?action=getState / POST saveProgress, upsertVocab, deleteVocab).
// Replace the default below, or paste the link in 设置 (saved to localStorage, which takes priority).
export const DEFAULT_GAS_URL = "你的_Web_App_部署URL";

const KEY = "duo-gas-url";

export function getGasUrl(): string {
  try {
    return localStorage.getItem(KEY) ?? DEFAULT_GAS_URL;
  } catch {
    return DEFAULT_GAS_URL;
  }
}

export function setGasUrl(url: string): void {
  localStorage.setItem(KEY, url.trim());
}

/** The placeholder (or an empty / non-https value) means "not configured → local mode". */
export const gasConfigured = (url: string) => /^https:\/\/\S+$/.test(url.trim());
