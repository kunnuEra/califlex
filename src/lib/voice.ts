// Voice guidance — Web Speech API (SpeechSynthesis).
// Android Chrome me Hindi/English voices mil jaati hain; koi network nahi chahiye
// (device ke local voices use hote hain), isliye ye bhi "offline" hai.

let enabled = true;
let rate = 1.02;
let pitch = 1.0;
let voiceURI: string | null = null;

export function setVoiceEnabled(v: boolean) {
  enabled = v;
  if (!v) window.speechSynthesis?.cancel();
}
export function voiceOn() {
  return enabled;
}
export function setVoiceRate(r: number) {
  rate = Math.max(0.6, Math.min(1.6, r));
}

function pickVoice(): SpeechSynthesisVoice | null {
  const vs = window.speechSynthesis?.getVoices() ?? [];
  if (!vs.length) return null;
  if (voiceURI) {
    const v = vs.find((x) => x.voiceURI === voiceURI);
    if (v) return v;
  }
  // priority: hi-IN > en-IN > koi bhi en > first
  return (
    vs.find((v) => v.lang === "hi-IN") ??
    vs.find((v) => v.lang === "en-IN") ??
    vs.find((v) => v.lang?.toLowerCase().startsWith("en")) ??
    vs[0]
  );
}

export function primeVoices() {
  // kuch browsers me voices async load hoti hain — pehle call se warm up
  try {
    window.speechSynthesis?.getVoices();
  } catch {
    /* ignore */
  }
}

export interface SpeakOpts {
  /** bolne se pehle kitni der ruke (ms) — queue ke liye */
  delay?: number;
  interrupt?: boolean; // purana bolna band karke naya bolo
  lang?: string;
}

const timers: number[] = [];

export function speak(text: string, o: SpeakOpts = {}) {
  if (!enabled) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  if (o.interrupt !== false) synth.cancel();
  const run = () => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice();
      if (v) u.voice = v;
      u.lang = o.lang ?? v?.lang ?? "en-IN";
      u.rate = rate;
      u.pitch = pitch;
      u.volume = 1;
      synth.speak(u);
    } catch {
      /* speech optional hai — counting chalta rahe */
    }
  };
  if (o.delay) timers.push(window.setTimeout(run, o.delay));
  else run();
}

export function stopSpeaking() {
  timers.forEach(clearTimeout);
  timers.length = 0;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}

/** Camera ke liye standard pose instructions. */
export const LINES = {
  welcome: "Camera on. Place the phone on the floor, side-on. Keep your full body in frame.",
  squatWelcome: "Camera on. Place the phone two meters away. Stand tall with your full body in frame.",
  checking: "Checking your pose. Get into plank position.",
  squatChecking: "Checking your pose. Stand tall, full body visible.",
  squatStand: "Stand up straight, full body in frame.",
  good: "Excellent. Pose locked.",
  notFound: "No body detected. Move back a little.",
  hidden: "Key joints are hidden. Move sideways.",
  notFlat: "Flatten your body. Get into plank position.",
  hands: "Hands on the floor, below your shoulders.",
  start: "Three, two, one. Go!",
  go: "Go!",
  done: "Set complete. Nice work.",
};
