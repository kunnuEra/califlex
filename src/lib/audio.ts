// CaliFlex audio engine — sab sound WebAudio se banate hain (koi mp3 file nahi,
// isliye app chhota rehta hai aur sound turant bajta hai — network wait zero).
//
// Zaroori baat: har event ka apna alag signature sound hai, taaki aankh dekhne
// ki zaroorat na pade — kaan se hi pata chal jaye kya hua.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function ac(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** User ke gesture par audio unlock karo (iOS/Android policy). */
export function unlockAudio() {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  g.gain.value = 0.0001;
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + 0.02);
}

export function setVolume(v: number) {
  if (master) master.gain.value = Math.max(0, Math.min(1, v));
}

interface ToneOpts {
  f: number;
  t?: number; // start offset (s)
  d?: number; // duration (s)
  type?: OscillatorType;
  gain?: number;
  to?: number; // glide target frequency
  pan?: number;
}

function tone({ f, t = 0, d = 0.12, type = "sine", gain = 0.14, to }: ToneOpts) {
  const c = ac();
  if (!c || !master) return;
  const now = c.currentTime + t;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, now);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), now + d);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, now + d);
  osc.connect(g).connect(master);
  osc.start(now);
  osc.stop(now + d + 0.03);
}

/** Chhota noise burst — "click"/texture ke liye. */
function noise(t = 0, d = 0.05, gain = 0.06, hp = 1200) {
  const c = ac();
  if (!c || !master) return;
  const now = c.currentTime + t;
  const len = Math.max(1, Math.floor(c.sampleRate * d));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const filt = c.createBiquadFilter();
  filt.type = "highpass";
  filt.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(filt).connect(g).connect(master);
  src.start(now);
}

/* =====================================================================
   SOUND SIGNATURES
   ===================================================================== */

/**
 * PUSH-UP REP — naya sound (purane "beep-beep" se bilkul alag).
 * Design: ek short "tick" (joint click) + ek warm "thump" (body down) +
 * ek bright upward blip. Teeno mil kar ek hi "rep landed" feel dete hain.
 * Yeh jaan-boojh kar low-frequency pe hai taaki phone ke speaker pe bhi
 * sunai de, chaahe background me music chal raha ho.
 */
export function sfxRep(streak = 0) {
  const lift = Math.min(streak, 8) * 22; // jaise-jaise streak badhe, pitch thoda chadhe
  noise(0, 0.035, 0.05, 2200); // tick
  tone({ f: 128 + lift, t: 0.005, d: 0.09, type: "sine", gain: 0.2, to: 84 + lift }); // thump
  tone({ f: 520 + lift, t: 0.02, d: 0.07, type: "triangle", gain: 0.07 }); // blip
}

/** SQUAT REP — thoda deeper/softer, push-up se distinct. */
export function sfxSquat(streak = 0) {
  const lift = Math.min(streak, 8) * 16;
  noise(0, 0.03, 0.04, 1400);
  tone({ f: 96 + lift, t: 0, d: 0.11, type: "sine", gain: 0.22, to: 62 + lift });
}

/** REJECT / galat rep — neeche girte hue do buzz. */
export function sfxReject() {
  tone({ f: 200, t: 0, d: 0.1, type: "sawtooth", gain: 0.11, to: 150 });
  tone({ f: 150, t: 0.11, d: 0.16, type: "sawtooth", gain: 0.1, to: 92 });
  noise(0, 0.06, 0.05, 500);
}

/** POSE DONE — 3-note chime + shimmer. Ye "ab taiyaar ho" signal hai. */
export function sfxPoseDone() {
  tone({ f: 523.25, t: 0, d: 0.13, type: "sine", gain: 0.16 }); // C5
  tone({ f: 659.25, t: 0.1, d: 0.13, type: "sine", gain: 0.16 }); // E5
  tone({ f: 783.99, t: 0.2, d: 0.3, type: "sine", gain: 0.18 }); // G5
  tone({ f: 1567.98, t: 0.2, d: 0.4, type: "sine", gain: 0.05 }); // shimmer
  noise(0.2, 0.25, 0.03, 4000);
}

/** Countdown beep — n = 3,2,1. Har number par pitch badhti hai. */
export function sfxCount(n: number) {
  const f = n <= 1 ? 880 : 620;
  tone({ f, t: 0, d: 0.11, type: "square", gain: 0.1 });
  tone({ f: f * 2, t: 0, d: 0.06, type: "sine", gain: 0.05 });
}

/** GO! — set shuru. */
export function sfxGo() {
  tone({ f: 660, t: 0, d: 0.09, type: "square", gain: 0.12 });
  tone({ f: 990, t: 0.08, d: 0.22, type: "square", gain: 0.13 });
  noise(0.08, 0.1, 0.04, 2500);
}

/** SET COMPLETE — chhoti fanfare. */
export function sfxComplete() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => tone({ f, t: i * 0.09, d: i === notes.length - 1 ? 0.5 : 0.14, type: "sine", gain: 0.15 }));
  tone({ f: 261.63, t: 0, d: 0.6, type: "triangle", gain: 0.07 });
}

/** Notification pop — halke se, taaki bar-bar chidhe na. */
export function sfxNotify() {
  tone({ f: 880, t: 0, d: 0.07, type: "sine", gain: 0.09 });
  tone({ f: 1320, t: 0.06, d: 0.1, type: "sine", gain: 0.07 });
}

/** Chat: bheja */
export function sfxSend() {
  tone({ f: 700, t: 0, d: 0.06, type: "sine", gain: 0.08, to: 1100 });
}

/** Chat: aaya */
export function sfxRecv() {
  tone({ f: 1100, t: 0, d: 0.06, type: "sine", gain: 0.08 });
  tone({ f: 780, t: 0.06, d: 0.1, type: "sine", gain: 0.07 });
}

/** Peer connect / disconnect */
export function sfxPeer(up: boolean) {
  if (up) {
    tone({ f: 440, t: 0, d: 0.09, type: "sine", gain: 0.1 });
    tone({ f: 660, t: 0.08, d: 0.14, type: "sine", gain: 0.1 });
  } else {
    tone({ f: 500, t: 0, d: 0.1, type: "sine", gain: 0.09, to: 300 });
  }
}

/** Milestone / PR */
export function sfxMilestone() {
  [784, 988, 1175, 1568].forEach((f, i) => tone({ f, t: i * 0.07, d: 0.16, type: "triangle", gain: 0.12 }));
}

/** Error / permission denied */
export function sfxError() {
  tone({ f: 180, t: 0, d: 0.22, type: "square", gain: 0.09, to: 110 });
}

/** Haptics — vibration pattern, sound ke saath. */
export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}
