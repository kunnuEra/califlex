import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Award, Crown, Diamond, Shield } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { applyTheme, type ThemeId } from "./theme";

/* ===========================================================================
   CALIFLEX STORE  (v2)
   Badlav:
     • saara demo/fake data hata diya — profile khali se shuru hota hai
     • onboarding (username + UPI + city/state) ke baad hi app khulta hai
     • LIVE counters — rep/steps ginte waqt turant profile me dikhte hain
     • XP ka formula ek jagah documented hai (XP_RULES)
     • settings: sound / voice / haptics / CRT / reduce-motion / volume
   ========================================================================= */

export type Exercise = "pushup" | "squat";
export type Metric = "pushup" | "squat" | "steps";
export type SessionType = Exercise | "run";

export interface Session {
  id: string;
  type: SessionType;
  reps: number; // reps, ya run me steps
  rejected: number; // anti-cheat ne rok diye
  durationSec: number;
  distanceKm?: number;
  at: number;
  /** source: camera AI, manual entry, ya imported */
  src?: "ai" | "manual" | "import";
}

export interface Profile {
  name: string;
  handle: string; // insta-jaisa username
  upi: string;
  city: string;
  stateName: string;
  bio: string;
  avatar: string | null;
  createdAt: number;
}

export interface PeerMeta {
  id: string;
  name: string;
  handle: string;
  city?: string;
  connectedAt: number;
  lastSeen: number;
}

export interface ChatMsg {
  id: string;
  /** "global" ya peer ka id */
  room: string;
  /** "me" ya peer id */
  from: string;
  to?: string;
  text?: string;
  /** IndexedDB key — image bytes yahin device pe rehti hain */
  imgId?: string;
  at: number;
  mine?: boolean;
}

export interface Challenge {
  id: string;
  title: string;
  desc: string;
  metric: Metric;
  goal: number; // 0 = "jo zyada so max"
  hours: number;
  createdAt: number;
  mine: boolean;
  /** 1v1 duel: dost ka peer id */
  opponent?: string;
  myScore?: number;
  theirScore?: number;
}

export interface Settings {
  sound: boolean;
  voice: boolean;
  haptics: boolean;
  volume: number;
  scanlines: boolean;
  rollBar: boolean;
  reduceMotion: boolean;
  /** P2P: true = sirf same-WiFi (koi server/STUN nahi) */
  lanOnly: boolean;
  notifySystem: boolean;
}

export interface State {
  v: 2;
  onboarded: boolean;
  profile: Profile;
  theme: ThemeId;
  customAccent: string;
  settings: Settings;
  sessions: Session[];
  /** chalte hue set ka live count — profile/tiles isi se turant update hote hain */
  live: { pushup: number; squat: number; steps: number; rejected: number; since: number } | null;
  joined: Record<string, { progress: number; joinedAt: number }>;
  challenges: Challenge[];
  chats: Record<string, ChatMsg[]>;
  peers: Record<string, PeerMeta>;
}

const KEY = "califlex.v2";
const OLD_KEYS = ["califlex.v1"];

const emptyLive = () => ({ pushup: 0, squat: 0, steps: 0, rejected: 0, since: Date.now() });

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  voice: true,
  haptics: true,
  volume: 0.9,
  scanlines: false,
  rollBar: false,
  reduceMotion: false,
  lanOnly: true,
  notifySystem: false,
};

const blank = (): State => ({
  v: 2,
  onboarded: false,
  profile: { name: "", handle: "", upi: "", city: "", stateName: "", bio: "", avatar: null, createdAt: Date.now() },
  theme: "kuxyellow",
  customAccent: "",
  settings: { ...DEFAULT_SETTINGS },
  sessions: [],
  live: null,
  joined: {},
  challenges: [],
  chats: {},
  peers: {},
});

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<State>;
      const b = blank();
      return {
        ...b,
        ...p,
        v: 2,
        profile: { ...b.profile, ...(p.profile ?? {}) },
        settings: { ...b.settings, ...(p.settings ?? {}) },
        live: p.live ?? null,
      };
    }
  } catch {
    /* corrupt state → fresh start */
  }
  // purana v1 (demo data) hata do — user ne mana kiya hai
  OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  return blank();
}

/* ===========================================================================
   XP — poora formula yahin, taaki kabhi surprise na ho
   ---------------------------------------------------------------------------
   1 push-up          = 2 XP
   1 squat            = 1.5 XP
   50 steps           = 1 XP
   challenge join     = 50 XP
   1v1 duel jeeto     = 100 XP
   rejected reps      = 0 XP (koi shortcut nahi)
   ---------------------------------------------------------------------------
   Logic: reps ka XP zyada kyunki unme form/effort lagta hai; steps saste
   kyunki woh roz ke chalte hain. Rejected ko zero isliye ki anti-cheat
   bypass karke XP farm na ho sake.
   ========================================================================= */
export const XP_RULES = { pushup: 2, squat: 1.5, stepsPer: 50, join: 50, duelWin: 100 };

export interface Tier {
  name: string;
  min: number;
  color: string;
  icon: LucideIcon;
  /** level jitna upar, glow utna tez (CSS --tier-glow / --tier-speed) */
  glow: number;
  speed: string;
}

export const TIERS: Tier[] = [
  { name: "Bronze", min: 0, color: "#cd7f32", icon: Shield, glow: 8, speed: "3.6s" },
  { name: "Gold", min: 1500, color: "#ffd60a", icon: Award, glow: 16, speed: "2.4s" },
  { name: "Platinum", min: 5000, color: "#7fe3d6", icon: Crown, glow: 22, speed: "1.7s" },
  { name: "Diamond", min: 12000, color: "#8ab6ff", icon: Diamond, glow: 30, speed: "1.2s" },
];

export function tierFor(xp: number) {
  let i = 0;
  TIERS.forEach((t, idx) => {
    if (xp >= t.min) i = idx;
  });
  const cur = TIERS[i];
  const next = TIERS[i + 1];
  const pct = next ? (xp - cur.min) / (next.min - cur.min) : 1;
  return { ...cur, index: i, next, pct, xp };
}

/** XP = sessions (live counter abhi tak commit nahi hua) + joins + duel wins */
export function xpOf(s: State) {
  let xp = 0;
  for (const x of s.sessions) {
    if (x.type === "pushup") xp += x.reps * XP_RULES.pushup;
    else if (x.type === "squat") xp += Math.round(x.reps * XP_RULES.squat);
    else xp += Math.floor(x.reps / XP_RULES.stepsPer);
  }
  if (s.live) {
    xp += s.live.pushup * XP_RULES.pushup;
    xp += Math.round(s.live.squat * XP_RULES.squat);
    xp += Math.floor(s.live.steps / XP_RULES.stepsPer);
  }
  xp += Object.keys(s.joined).length * XP_RULES.join;
  for (const c of s.challenges) if (c.opponent && c.myScore != null && c.theirScore != null && c.myScore > c.theirScore) xp += XP_RULES.duelWin;
  return Math.round(xp);
}

export function totals(s: State) {
  const t = { pushup: 0, squat: 0, steps: 0, km: 0, rejected: 0, sessions: s.sessions.length };
  const add = (x: Session) => {
    if (x.type === "pushup") t.pushup += x.reps;
    else if (x.type === "squat") t.squat += x.reps;
    else {
      t.steps += x.reps;
      t.km += x.distanceKm ?? 0;
    }
    t.rejected += x.rejected;
  };
  s.sessions.forEach(add);
  if (s.live) {
    t.pushup += s.live.pushup;
    t.squat += s.live.squat;
    t.steps += s.live.steps;
    t.rejected += s.live.rejected;
  }
  return t;
}

/** Aaj ka count — live reps ke saath (bug: pehle live nahi dikhta tha) */
export function todayStats(s: State) {
  const today = new Date().toDateString();
  const o = { pushup: 0, squat: 0, steps: 0, km: 0, sets: 0 };
  for (const x of s.sessions) {
    if (new Date(x.at).toDateString() !== today) continue;
    if (x.type === "pushup") o.pushup += x.reps;
    else if (x.type === "squat") o.squat += x.reps;
    else {
      o.steps += x.reps;
      o.km += x.distanceKm ?? 0;
    }
    o.sets++;
  }
  if (s.live) {
    o.pushup += s.live.pushup;
    o.squat += s.live.squat;
    o.steps += s.live.steps;
  }
  return o;
}

export function streak(s: State) {
  const days = new Set(s.sessions.map((x) => new Date(x.at).toDateString()));
  if (s.live && (s.live.pushup || s.live.squat || s.live.steps)) days.add(new Date().toDateString());
  let n = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/* ============================== Context ================================ */

interface Ctx {
  s: State;
  set: (fn: (s: State) => State) => void;
  addSession: (x: Omit<Session, "id" | "at">) => void;
  /** live counter — har accepted rep par */
  bump: (type: Metric, n?: number, rejected?: number) => void;
  clearLive: () => void;
  finishOnboarding: (p: Partial<Profile>) => void;
  reset: () => void;
}

const C = createContext<Ctx>(null as unknown as Ctx);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State>(load);
  const saveT = useRef(0);

  // throttle: har rep pe localStorage likhna expensive hai (yahi ek lag ka karan tha)
  useEffect(() => {
    window.clearTimeout(saveT.current);
    saveT.current = window.setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch {
        /* quota — chat images IndexedDB me hain, isliye sirf state chhota raho */
      }
    }, 250);
    return () => window.clearTimeout(saveT.current);
  }, [s]);

  useEffect(() => applyTheme(s.theme, s.customAccent), [s.theme, s.customAccent]);

  // reduce-motion (CRT overlay hata diya gaya hai — user ko scan animation pasand nahi)
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", s.settings.reduceMotion);
  }, [s.settings.reduceMotion]);

  const set = useCallback((fn: (s: State) => State) => setS((p) => fn(p)), []);

  const bump = useCallback((type: Metric, n = 1, rejected = 0) => {
    setS((p) => {
      const live = p.live && Date.now() - p.live.since < 6 * 3600e3 ? p.live : emptyLive();
      return {
        ...p,
        live: {
          ...live,
          pushup: live.pushup + (type === "pushup" ? n : 0),
          squat: live.squat + (type === "squat" ? n : 0),
          steps: live.steps + (type === "steps" ? n : 0),
          rejected: live.rejected + rejected,
        },
      };
    });
  }, []);

  const clearLive = useCallback(() => setS((p) => ({ ...p, live: null })), []);

  const addSession = useCallback((x: Omit<Session, "id" | "at">) => {
    setS((p) => {
      const metric: Metric = x.type === "run" ? "steps" : x.type;
      const joined = { ...p.joined };
      // joined challenges ka progress bhi turant badhao
      for (const cid of Object.keys(p.challenges.reduce<Record<string, Challenge>>((a, c) => ({ ...a, [c.id]: c }), {}))) {
        const ch = p.challenges.find((c) => c.id === cid);
        if (ch && ch.metric === metric && joined[cid]) joined[cid] = { ...joined[cid], progress: joined[cid].progress + x.reps };
      }
      return {
        ...p,
        live: null,
        joined,
        sessions: [{ ...x, id: uid(), at: Date.now() }, ...p.sessions].slice(0, 400),
      };
    });
  }, []);

  const finishOnboarding = useCallback((p: Partial<Profile>) => {
    setS((prev) => ({ ...prev, onboarded: true, profile: { ...prev.profile, ...p, createdAt: prev.profile.createdAt || Date.now() } }));
  }, []);

  const reset = useCallback(() => {
    localStorage.removeItem(KEY);
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
    setS(blank());
  }, []);

  const value = useMemo<Ctx>(() => ({ s, set, addSession, bump, clearLive, finishOnboarding, reset }), [s, set, addSession, bump, clearLive, finishOnboarding, reset]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

export const useStore = () => useContext(C);

/* ============================ Utilities =============================== */

export const validHandle = (h: string) => /^[a-z0-9._]{3,20}$/.test(h);
export const validUpi = (u: string) => /^[\w.-]{2,}@[a-z]{2,}$/i.test(u.trim());

/** UPI ID se sirf handle part dikhati hai (privacy) */
export function maskUpi(u: string) {
  const [who, dom] = u.split("@");
  if (!who || !dom) return u;
  const m = who.length <= 2 ? who[0] + "*" : who[0] + "*".repeat(Math.max(1, who.length - 2)) + who[who.length - 1];
  return `${m}@${dom}`;
}

/** Insta-style username suggestions */
export function suggestHandles(name: string) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (!base.length) return [];
  const a = base[0];
  const b = base[1] ?? "";
  const list = [`${a}`, `${a}.${b}`, `${a}_${b}`, `${a}${b}`, `${a}.reps`, `${a}flex`, `${a}.${b?.slice(0, 3)}`, `the.${a}`, `${a}_7x`];
  return Array.from(new Set(list.filter((x) => validHandle(x)))).slice(0, 6);
}

export const INDIAN_STATES = [
  "Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
  "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Odisha", "Punjab", "Rajasthan",
  "Tamil Nadu", "Telangana", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "Jammu & Kashmir",
  "Chandigarh", "Puducherry",
];
