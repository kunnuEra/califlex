// Self-test for RepEngine2 (3D world angle + OneEuro + hysteresis FSM).
// Run: npm run test:engine
// Core modes mirror the v1 expectations (clean=10, half/sag=0 counted, fast counted).
// Extra modes cover real-phone conditions: landmark jitter, visibility dropouts,
// fast reps, and 360-degree camera angles (front/side/back with z noise).
import { RepEngine2, type Engine2Mode } from "../src/lib/repEngine2";
import { syntheticPushup, type Kind, type LM } from "../src/lib/repEngine";

type Gen = (t: number) => LM[];

function jittered(t: number): LM[] {
  const lm = syntheticPushup(t, "clean");
  return lm.map((p, i) =>
    i < 29
      ? {
          ...p,
          x: p.x + 0.008 * Math.sin(t * 0.11 + i * 1.7),
          y: p.y + 0.008 * Math.cos(t * 0.063 + i * 2.9),
        }
      : p,
  );
}

const DROP_KEYS = [11, 12, 13, 14, 15, 16, 23, 24, 27, 28];
function dropout(t: number): LM[] {
  const lm = syntheticPushup(t, "clean");
  const phase = t % 1600;
  if (phase < 280 || phase > 520) return lm; // ~240ms blind window around the bottom
  return lm.map((p, i) => (DROP_KEYS.includes(i) ? { ...p, visibility: 0.05 } : p));
}

// Side-view squat athlete (image coords, y down). phase 0 = standing tall,
// 1 = deep squat (hips back/down, knees forward). "lean" = extreme forward
// torso lean at the bottom (bad form, must be rejected).
function syntheticSquat(tMs: number, mode: "clean" | "half" | "lean" | "fast"): LM[] {
  const period = mode === "fast" ? 500 : 1600;
  const phase = (Math.sin((tMs / period) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
  const depth = mode === "half" ? 0.35 : 1;
  const p = phase * depth;
  const lerp = (a: number, b: number) => a + (b - a) * p;
  const hip = { x: lerp(0.53, 0.42), y: lerp(0.45, 0.62) };
  const kn = { x: lerp(0.54, 0.68), y: lerp(0.65, 0.68) };
  const an = { x: 0.55, y: 0.85 };
  const shBot = mode === "lean" ? { x: 1.05, y: 0.55 } : { x: 0.56, y: 0.42 };
  const sh = { x: lerp(0.51, shBot.x), y: lerp(0.25, shBot.y) };
  const lm: LM[] = Array.from({ length: 33 }, () => ({ x: sh.x, y: sh.y, visibility: 0.9 }));
  const put = (i: number, pt: { x: number; y: number }, v = 0.98) => (lm[i] = { ...pt, visibility: v });
  [11, 12].forEach((i) => put(i, sh, i === 11 ? 0.98 : 0.6));
  [23, 24].forEach((i) => put(i, hip, i === 23 ? 0.98 : 0.6));
  [25, 26].forEach((i) => put(i, kn, i === 25 ? 0.98 : 0.6));
  [27, 28].forEach((i) => put(i, an, i === 27 ? 0.98 : 0.6));
  [31, 32].forEach((i) => put(i, { x: an.x + 0.03, y: an.y + 0.01 }, i === 31 ? 0.98 : 0.6));
  [29, 30].forEach((i) => put(i, { x: an.x - 0.02, y: an.y + 0.01 }, i === 29 ? 0.98 : 0.6));
  return lm;
}

// Rotate the 3D skeleton around the vertical (y) axis to simulate the phone
// being placed at any azimuth around the athlete (0 = side, 90 = front/back).
function rotateY(lm: LM[], deg: number): LM[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return lm.map((p) => ({ ...p, x: p.x * c + (p.z ?? 0) * s, z: -p.x * s + (p.z ?? 0) * c }));
}

function znoise(lm: LM[], t: number, amp = 0.02): LM[] {
  return lm.map((p, i) => ({ ...p, z: (p.z ?? 0) + amp * Math.sin(t * 0.07 + i * 1.3) }));
}

// MediaPipe PoseLandmarker "worldLandmarks" ka origin hips ke beech hota hai
// aur coordinates meters me hote hain. Isliye hip.y ~ 0 rehta hai aur body
// translate hone se shoulder/hip ka absolute y nahi badalta. Real phone data
// aisa hi hota hai — synthetic image-space athlete ko usi space me shift karo.
function originAtHip(lm: LM[]): LM[] {
  const hx = ((lm[23]?.x ?? 0) + (lm[24]?.x ?? 0)) / 2;
  const hy = ((lm[23]?.y ?? 0) + (lm[24]?.y ?? 0)) / 2;
  const hz = ((lm[23]?.z ?? 0) + (lm[24]?.z ?? 0)) / 2;
  return lm.map((p) => ({ ...p, x: p.x - hx, y: p.y - hy, z: (p.z ?? 0) - hz }));
}

// Realistic front view: left/right limbs are separated across the shoulders.
function separateSides(lm: LM[]): LM[] {
  const out = lm.map((p) => ({ ...p }));
  const off = 0.09;
  for (const [l, r] of [
    [11, 12],
    [13, 14],
    [15, 16],
    [23, 24],
    [25, 26],
    [27, 28],
    [31, 32],
  ]) {
    out[l] = { ...out[l], x: out[l].x - off };
    out[r] = { ...out[r], x: out[r].x + off };
  }
  return out;
}

function run(kind: Kind, mode: Engine2Mode, gen: Gen, ms = 16000) {
  const e = new RepEngine2(kind, { mode });
  let st = e.st;
  for (let t = 0; t < ms; t += 33) st = e.update(gen(t), t);
  return st;
}

const cases: { name: string; kind: Kind; mode: Engine2Mode; gen: Gen; ok: (c: number, r: number) => boolean }[] = [
  { name: "clean", kind: "pushup", mode: "angle3d", gen: (t) => syntheticPushup(t, "clean"), ok: (c, r) => c === 10 && r === 0 },
  { name: "half", kind: "pushup", mode: "angle3d", gen: (t) => syntheticPushup(t, "half"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "fast", kind: "pushup", mode: "angle3d", gen: (t) => syntheticPushup(t, "fast"), ok: (c) => c >= 25 },
  { name: "sag", kind: "pushup", mode: "angle3d", gen: (t) => syntheticPushup(t, "sag"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "clean-distance", kind: "pushup", mode: "distance", gen: (t) => syntheticPushup(t, "clean"), ok: (c) => c >= 9 },
  { name: "clean-jitter", kind: "pushup", mode: "angle3d", gen: jittered, ok: (c) => c >= 8 },
  {
    name: "pushup-world-origin",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => originAtHip(syntheticPushup(t, "clean")),
    ok: (c, r) => c === 10 && r === 0,
  },
  { name: "clean-dropout", kind: "pushup", mode: "angle3d", gen: dropout, ok: (c) => c >= 8 },
  {
    name: "pushup-rot-45",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticPushup(t, "clean"), 45), t),
    ok: (c) => c >= 8,
  },
  {
    name: "pushup-rot-90",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticPushup(t, "clean"), 90), t),
    ok: (c) => c >= 8,
  },
  {
    name: "pushup-rot-180",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticPushup(t, "clean"), 180), t),
    ok: (c) => c >= 8,
  },
  {
    name: "pushup-front-sep",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(separateSides(syntheticPushup(t, "clean")), 90), t),
    ok: (c) => c >= 8,
  },
  {
    name: "pushup-half-90",
    kind: "pushup",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticPushup(t, "half"), 90), t),
    ok: (c, r) => c === 0 && r >= 5,
  },
  { name: "squat-clean", kind: "squat", mode: "angle3d", gen: (t) => syntheticSquat(t, "clean"), ok: (c) => c >= 9 },
  {
    name: "squat-world-origin",
    kind: "squat",
    mode: "angle3d",
    gen: (t) => originAtHip(syntheticSquat(t, "clean")),
    ok: (c, r) => c === 10 && r === 0,
  },
  { name: "squat-half", kind: "squat", mode: "angle3d", gen: (t) => syntheticSquat(t, "half"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "squat-lean", kind: "squat", mode: "angle3d", gen: (t) => syntheticSquat(t, "lean"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "squat-fast", kind: "squat", mode: "angle3d", gen: (t) => syntheticSquat(t, "fast"), ok: (c) => c >= 24 },
  {
    name: "squat-rot-45",
    kind: "squat",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticSquat(t, "clean"), 45), t),
    ok: (c) => c >= 8,
  },
  {
    name: "squat-rot-90",
    kind: "squat",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticSquat(t, "clean"), 90), t),
    ok: (c) => c >= 8,
  },
  {
    name: "squat-rot-180",
    kind: "squat",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticSquat(t, "clean"), 180), t),
    ok: (c) => c >= 8,
  },
  {
    name: "squat-lean-90",
    kind: "squat",
    mode: "angle3d",
    gen: (t) => znoise(rotateY(syntheticSquat(t, "lean"), 90), t),
    ok: (c, r) => c === 0 && r >= 5,
  },
];

let fail = 0;
for (const tc of cases) {
  const st = run(tc.kind, tc.mode, tc.gen);
  const ok = tc.ok(st.count, st.rejected);
  if (!ok) fail++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${tc.name.padEnd(16)} counted=${st.count} rejected=${st.rejected}  "${st.feedback}"`,
  );
}

process.exit(fail ? 1 : 0);
