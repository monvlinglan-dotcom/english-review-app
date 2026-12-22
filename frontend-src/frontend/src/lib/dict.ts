/** Word lookup straight from the browser: Free Dictionary API (lemma, US phonetic, POS) + MyMemory (zh). */
import type { DictEntry } from "@/lib/types";
import { cleanWord } from "@/lib/localdb";

const DICT_URL = "https://api.dictionaryapi.dev/api/v2/entries/en/";
const MT_URL = "https://api.mymemory.translated.net/get";
const POS_ABBR: Record<string, string> = {
  noun: "n.", verb: "v.", adjective: "adj.", adverb: "adv.", preposition: "prep.", pronoun: "pron.",
  conjunction: "conj.", interjection: "int.", determiner: "det.", article: "art.", numeral: "num.", abbreviation: "abbr.",
};
const CJK = /[\u4e00-\u9fff]/;

function candidates(w: string): string[] {
  const out = [w];
  const base = w.endsWith("'s") ? w.slice(0, -2) : w;
  if (base !== w) out.push(base);
  if (base.endsWith("ies") && base.length > 4) out.push(base.slice(0, -3) + "y");
  if (base.endsWith("es") && base.length > 3) out.push(base.slice(0, -2));
  if (base.endsWith("s") && base.length > 3) out.push(base.slice(0, -1));
  if (base.endsWith("ing") && base.length > 5) out.push(base.slice(0, -3), base.slice(0, -3) + "e");
  if (base.endsWith("ed") && base.length > 4) out.push(base.slice(0, -2), base.slice(0, -1));
  // Prefer the base form (单词原形); fall back to the word as written.
  return Array.from(new Set([...out.slice(1), out[0]]));
}

interface DictApiEntry {
  word?: string;
  phonetic?: string;
  phonetics?: { text?: string; audio?: string }[];
  meanings?: { partOfSpeech?: string }[];
}

async function lookupDictionary(w: string): Promise<[string, string, string[]] | null> {
  for (const cand of candidates(w)) {
    let r: Response;
    try {
      r = await fetch(DICT_URL + encodeURIComponent(cand));
    } catch {
      return null;
    }
    if (!r.ok) continue;
    const data = (await r.json().catch(() => null)) as DictApiEntry[] | null;
    if (!Array.isArray(data) || !data.length) continue;
    const e = data[0];
    const ph = e.phonetics ?? [];
    const phon =
      ph.find((p) => p.text && (p.audio ?? "").includes("-us"))?.text || e.phonetic || ph.find((p) => p.text)?.text || "";
    const pos: string[] = [];
    for (const x of data)
      for (const m of x.meanings ?? []) {
        const ab = POS_ABBR[m.partOfSpeech ?? ""];
        if (ab && !pos.includes(ab)) pos.push(ab);
      }
    return [e.word ?? cand, phon, pos];
  }
  return null;
}

async function translate(w: string): Promise<string> {
  try {
    const r = await fetch(`${MT_URL}?q=${encodeURIComponent(w)}&langpair=en|zh-CN`);
    const data = (await r.json()) as {
      matches?: { translation?: string; quality?: number | string }[];
      responseData?: { translatedText?: string };
    };
    const seen: string[] = [];
    const matches = [...(data.matches ?? [])].sort((a, b) => Number(b.quality ?? 0) - Number(a.quality ?? 0));
    for (const m of matches) {
      const t = String(m.translation ?? "")
        .replace(/\s*[[(（].*?[\])）]\s*/g, "")
        .replace(/^[\s。，,.;；]+|[\s。，,.;；]+$/g, "");
      if (Number(m.quality ?? 0) >= 70 && CJK.test(t) && t.length <= 8 && !seen.includes(t)) seen.push(t);
      if (seen.length >= 3) break;
    }
    if (!seen.length) {
      const t = String(data.responseData?.translatedText ?? "").trim();
      if (CJK.test(t)) seen.push(t);
    }
    return seen.join("；");
  } catch {
    return "";
  }
}

export async function lookupWord(word: string): Promise<DictEntry> {
  const w = cleanWord(word);
  if (!w || w.length > 40) throw new Error("请选择一个英文单词");
  const found = await lookupDictionary(w);
  const lemma = found ? found[0] : w;
  let meaning = await translate(lemma);
  if (!meaning && lemma !== w) meaning = await translate(w);
  if (!found && !meaning) throw new Error("暂时查不到这个词，请检查网络后再试");
  return { word: w, lemma, phonetic: found?.[1] ?? "", pos: found?.[2] ?? [], meaning, found: !!found };
}
