// Self-test for RepEngine2 (3D world angle + OneEuro + hysteresis FSM).
// Run: npm run test:engine
// Core modes mirror the v1 expectations (clean=10, half/fast/sag=0 counted).
// Extra modes cover real-phone conditions the v1 synthetic athlete lacked:
// landmark jitter and short visibility dropouts at the bottom of the rep.
import { RepEngine2, type Engine2Mode } from "../src/lib/repEngine2";
import { syntheticPushup, type LM } from "../src/lib/repEngine";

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
function syntheticSquat(tMs: number, mode: "clean" | "half" | "lean"): LM[] {
  const period = 1600;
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

function run(mode: Engine2Mode, gen: Gen) {
  const e = new RepEngine2("pushup", { mode });
  let st = e.st;
  for (let t = 0; t < 16000; t += 33) st = e.update(gen(t), t);
  return st;
}

const cases: { name: string; ok: (c: number, r: number) => boolean; mode: Engine2Mode; gen: Gen }[] = [
  { name: "clean", mode: "angle3d", gen: (t) => syntheticPushup(t, "clean"), ok: (c) => c === 10 },
  { name: "half", mode: "angle3d", gen: (t) => syntheticPushup(t, "half"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "fast", mode: "angle3d", gen: (t) => syntheticPushup(t, "fast"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "sag", mode: "angle3d", gen: (t) => syntheticPushup(t, "sag"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "clean-distance", mode: "distance", gen: (t) => syntheticPushup(t, "clean"), ok: (c) => c >= 9 },
  { name: "clean-jitter", mode: "angle3d", gen: jittered, ok: (c) => c >= 8 },
  { name: "clean-dropout", mode: "angle3d", gen: dropout, ok: (c) => c >= 8 },
];

let fail = 0;
for (const tc of cases) {
  const st = run(tc.mode, tc.gen);
  const ok = tc.ok(st.count, st.rejected);
  if (!ok) fail++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${tc.name.padEnd(16)} counted=${st.count} rejected=${st.rejected}  "${st.feedback}"`,
  );
}
const squatCases: { name: string; ok: (c: number, r: number) => boolean; gen: Gen }[] = [
  { name: "squat-clean", gen: (t) => syntheticSquat(t, "clean"), ok: (c) => c >= 9 },
  { name: "squat-half", gen: (t) => syntheticSquat(t, "half"), ok: (c, r) => c === 0 && r >= 5 },
  { name: "squat-lean", gen: (t) => syntheticSquat(t, "lean"), ok: (c, r) => c === 0 && r >= 5 },
];

for (const tc of squatCases) {
  const e = new RepEngine2("squat", { mode: "angle3d" });
  let st = e.st;
  for (let t = 0; t < 16000; t += 33) st = e.update(tc.gen(t), t);
  const ok = tc.ok(st.count, st.rejected);
  if (!ok) fail++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${tc.name.padEnd(16)} counted=${st.count} rejected=${st.rejected}  "${st.feedback}"`,
  );
}

process.exit(fail ? 1 : 0);
