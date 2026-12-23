// Self-test for the anti-cheat rep engine using a synthetic athlete.
// Run: npm run test:engine
import { RepEngine, syntheticPushup } from "../src/lib/repEngine";

const expect: Record<string, { count: number; minRejected: number }> = {
  clean: { count: 10, minRejected: 0 },
  half: { count: 0, minRejected: 5 },
  fast: { count: 0, minRejected: 5 },
  sag: { count: 0, minRejected: 5 },
};
let fail = 0;
for (const m of ["clean", "half", "fast", "sag"] as const) {
  const e = new RepEngine("pushup");
  let st = e.st;
  for (let t = 0; t < 16000; t += 33) st = e.update(syntheticPushup(t, m), t);
  const ok = st.count === expect[m].count && st.rejected >= expect[m].minRejected;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${m.padEnd(6)} counted=${st.count} rejected=${st.rejected}  "${st.feedback}"`);
}
process.exit(fail ? 1 : 0);
