// Soft Web Audio synthesized feedback sounds — no audio assets.
let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.18, endFreq?: number) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  correct() {
    tone(659.25, 0, 0.16);
    tone(830.61, 0.08, 0.16);
    tone(987.77, 0.16, 0.28, "sine", 0.16);
  },
  wrong() {
    tone(220, 0, 0.16, "triangle", 0.16, 180);
    tone(165, 0.13, 0.24, "triangle", 0.14, 140);
  },
  tap() {
    tone(420, 0, 0.05, "sine", 0.06);
  },
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.5 - i * 0.05, "sine", 0.12));
    tone(1318.5, 0.42, 0.5, "sine", 0.06);
  },
};
