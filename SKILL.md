---
name: califlex-dev
description: Rules and context for any AI agent building or extending the CaliFlex app (AI rep counter + challenges + chat).
---

# CaliFlex — Agent Skill / Memory

## Project facts
- Stack: React 19 + Vite + Tailwind v4 + TypeScript. Pose: `@mediapipe/tasks-vision` (WASM loaded from jsDelivr, model from Google Storage).
- 3 swipe sections: **Train**, **Arena**, **Social**. Profile lives inside Social and opens from the header avatar.
- State: `src/store.tsx` (localStorage key `califlex.v1`). No backend in v0.1.
- Themes: `src/theme.ts` sets CSS variables, exposed as Tailwind colors `bg surface surface2 line ink muted accent accent2 onaccent`. **Never hard-code colors.** Use these tokens so all 6 themes keep working.

## Golden rules
1. **Rep engine is sacred.** Any change to `src/lib/repEngine.ts` must keep `npm run test:engine` passing (clean = 10, half / fast / sag = 0 counted). Add a new synthetic mode + test for every new cheat you defend against.
2. Self-test / demo reps must **never** be saved to the profile or challenges.
3. Video never leaves the device. For server verification, upload **landmark traces only**.
4. **No paid-entry + cash-prize contests** (India Online Gaming Act 2025). Entry is always free; prizes are sponsor-funded; Pro is a flat subscription that gives no ranking advantage.
5. Mobile-first: test at 375×812, respect `env(safe-area-inset-*)`, tap targets ≥ 40 px.
6. Run `npx tsc --noEmit -p . && npm run build && npm run test:engine` before every commit.
7. Only copy code from repos with permissive licenses (MIT / Apache / BSD). AGPL or no-license repos are for reading only.

## Adding a new exercise
1. Add a `Kind` in `repEngine.ts`, plus thresholds in `CONFIG`.
2. Implement `private <name>()` with the same pattern: smooth the angle, check position, run the up→down→up FSM, and validate drop, tempo and form.
3. Add a synthetic generator + tests.
4. Add it to the `Train` segmented control and to `Metric` in the store.

## Next tasks (priority)
1. Supabase auth + leaderboard table + realtime chat channel
2. Capacitor Android/iOS + native step counter plugin
3. Liveness prompt during challenge sets
4. Calibration warm-up per user
5. Voice rep count (speechSynthesis)
