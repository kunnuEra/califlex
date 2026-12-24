// Self-test for the anti-cheat rep engine using a synthetic athlete.
// Run: npm run test:engine
import { RepEngine, syntheticPushup } from "../src/lib/repEngine";

const cases: { name: string; mode: "clean" | "half" | "fast" | "sag"; ok: (c: number, r: number) => boolean }[] = [
  { name: "clean", mode: "clean", ok: (c, r) => c === 10 && r === 0 },
  { name: "half", mode: "half", ok: (c, r) => c === 0 && r >= 5 },
  { name: "fast", mode: "fast", ok: (c) => c >= 25 },
  { name: "sag", mode: "sag", ok: (c, r) => c === 0 && r >= 5 },
];

let fail = 0;
for (const tc of cases) {
  const e = new RepEngine("pushup");
  let st = e.st;
  for (let t = 0; t < 16000; t += 33) st = e.update(syntheticPushup(t, tc.mode), t);
  const ok = tc.ok(st.count, st.rejected);
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${tc.name.padEnd(6)} counted=${st.count} rejected=${st.rejected}  "${st.feedback}"`);
}
process.exit(fail ? 1 : 0);
