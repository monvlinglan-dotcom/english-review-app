// Built-in American-English TTS on the browser's Web Speech API — no API key needed.
// iOS Safari notes: speak() must run synchronously inside the tap handler, the utterance
// must be kept referenced (else onend never fires / GC'd mid-sentence), and cancel() is only
// called when something is actually queued (cancel-then-speak drops the next utterance on some engines).
import { useSyncExternalStore } from "react";

const VOICE_KEY = "duo-voice-uri";
const RATE_KEY = "duo-rate";

const PRIORITY = [
  "natural",
  "neural",
  "google us english",
  "samantha",
  "ava",
  "jenny",
  "aria",
  "allison",
  "evan",
  "nathan",
  "zoe",
  "susan",
  "tom",
  "alex",
];
const ROBOTIC =
  /compact|espeak|novelty|bad news|bells|boing|bubbles|cellos|whisper|zarvox|trinoids|jester|organ|superstar|wobble|albert|bahh|fred|junior|ralph|kathy|grandma|grandpa|rocko|shelley|flo\b|eddy|reed|sandy|good news|hysterical/i;

let voices: SpeechSynthesisVoice[] = [];
let rate = Number(localStorage.getItem(RATE_KEY) || "1") || 1;
let preferredUri = localStorage.getItem(VOICE_KEY) || "";
let current: SpeechSynthesisUtterance | null = null;
let speakingId: string | null = null;
let version = 0;
const listeners = new Set<() => void>();

const synth: SpeechSynthesis | null = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

function emit() {
  version++;
  listeners.forEach((l) => l());
}

function normLang(v: SpeechSynthesisVoice) {
  return v.lang.replace("_", "-").toLowerCase();
}

export function voiceScore(v: SpeechSynthesisVoice): number {
  const n = v.name.toLowerCase();
  const lang = normLang(v);
  let s = lang === "en-us" ? 100 : lang.startsWith("en") ? 20 : -200;
  const idx = PRIORITY.findIndex((p) => n.includes(p));
  if (idx >= 0) s += 60 - idx * 3;
  if (/enhanced|premium|online/.test(n)) s += 15;
  if (ROBOTIC.test(n)) s -= 90;
  return s;
}

function loadVoices() {
  if (!synth) return;
  const list = synth.getVoices().filter((v) => normLang(v).startsWith("en"));
  voices = list.sort((a, b) => voiceScore(b) - voiceScore(a));
  emit();
}

if (synth) {
  loadVoices();
  synth.addEventListener?.("voiceschanged", loadVoices);
  // Some iOS versions populate voices late and never fire voiceschanged.
  let tries = 0;
  const t = window.setInterval(() => {
    tries++;
    if (voices.length || tries > 20) window.clearInterval(t);
    else loadVoices();
  }, 250);
}

export const ttsSupported = !!synth;

export function usVoices(): SpeechSynthesisVoice[] {
  return voices.filter((v) => normLang(v) === "en-us").concat(voices.filter((v) => normLang(v) !== "en-us"));
}

export function selectedVoice(): SpeechSynthesisVoice | null {
  return voices.find((v) => v.voiceURI === preferredUri) ?? voices[0] ?? null;
}

export function setVoice(uri: string) {
  preferredUri = uri;
  localStorage.setItem(VOICE_KEY, uri);
  emit();
}

export function getRate() {
  return rate;
}

export function setRate(r: number) {
  rate = r;
  localStorage.setItem(RATE_KEY, String(r));
  emit();
}

export interface SpeakOpts {
  rate?: number;
  id?: string;
  onEnd?: () => void;
}

export function stop() {
  if (!synth) return;
  if (current) {
    current.onend = null;
    current.onerror = null;
  }
  if (synth.speaking || synth.pending) synth.cancel();
  current = null;
  speakingId = null;
  emit();
}

export function speak(text: string, opts: SpeakOpts = {}): boolean {
  if (!synth || !text.trim()) return false;
  if (current) {
    current.onend = null;
    current.onerror = null;
  }
  if (synth.speaking || synth.pending) synth.cancel();
  if (synth.paused) synth.resume();
  const u = new SpeechSynthesisUtterance(text);
  const v = selectedVoice();
  if (v) u.voice = v;
  u.lang = v?.lang || "en-US";
  u.rate = opts.rate ?? rate;
  u.pitch = 1;
  u.volume = 1;
  const done = () => {
    if (current !== u) return;
    current = null;
    speakingId = null;
    emit();
    opts.onEnd?.();
  };
  u.onend = done;
  u.onerror = (e) => {
    if (e.error === "interrupted" || e.error === "canceled") return;
    done();
  };
  current = u;
  speakingId = opts.id ?? text;
  emit();
  synth.speak(u);
  return true;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders on voice list / rate / speaking changes. */
export function useSpeech() {
  useSyncExternalStore(subscribe, () => version);
  return { voices: usVoices(), voice: selectedVoice(), rate, speakingId, supported: ttsSupported };
}
