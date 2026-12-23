# CaliFlex — Product Blueprint (v0.2 → v1.0)

> AI-verified push-up / squat / step counter + challenges + leaderboards + ranks + direct P2P chat.
> Open source under MIT. No accounts, no backend, video never leaves the device.

## 1. The three sections

The app is a mobile-first single-file React app with a bottom nav and horizontal swipe pager (like a social app).

| # | Section | What is inside |
|---|---|---|
| 1 | **Train** | Push-up counter (camera AI), squat counter (camera AI), Run / Steps tracker (accelerometer + GPS), recent sessions, streaks, XP rules |
| 2 | **Arena** | Create or join challenges, real-log leaderboards, friend duels sent over P2P, 7 ranks from Bronze to Legend, global weekly leaderboard placeholder (COMING SOON) |
| 3 | **Social** | Chats (direct P2P conversations + global room placeholder marked COMING SOON), P2P connect via 6-digit code or QR, profile (avatar, name, @handle, city, private UPI ID, KUX PIXEL theme picker, sound / voice / notification toggles) |

## 2. Identity and style

- **Visual identity:** KUX PIXEL — black panels with one loud accent, Press Start 2P + VT323 pixel fonts, stepped-corner clip paths (no border-radius), CRT scanlines, hard offset shadows.
- **Themes (6):** KUX Yellow (default), KUX Blood, KUX Mint, KUX Ice, KUX Paper, KUX Amber.
- **Brand glyph:** stylized `C` arc with a plus mark (CaliFlex mark) in `src/components/Logos.tsx`.
- **Tone:** short, punchy English UI labels; feedback is immediate (sound, voice, toast).

## 3. Rep verification (honest counting)

- Pose inference is on-device (MediaPipe Pose Landmarker, Lite model, GPU with CPU fallback).
- Engine v2 uses 3D joint angles, One-Euro filtering, hysteresis with 2-frame confirmation, range-of-motion and tempo gates, a soft body-line score, and visibility hold.
- Cheats that must fail: shallow half reps, bouncing with no lockout, machine-gun tempo, sagging hips / collapsed chest, out-of-frame body.
- The engine is covered by 14 synthetic-athlete tests (`npm run test:engine`), run before every APK build.

## 4. Social without servers

- Friends connect directly phone-to-phone via Trystero (public Nostr relays for discovery, WebRTC data channels for data, DTLS encrypted).
- Pairing: host creates a 6-digit code and QR (`CALIFLEX-PAIR:<code>`); friend scans or types the code. Works across Wi-Fi and mobile data.
- The wire protocol carries hello, chat, photos, typing, read receipts, stats and duel actions. Nothing is stored on a server.
- Global rooms and global leaderboards are deliberately postponed until a privacy-respecting shared backend design exists; in-app they show COMING SOON.

## 5. XP, ranks and challenges

- XP comes from form-verified reps, steps and challenge participation; tiers run from Bronze to Legend.
- Challenges are free or sponsored. Leaderboards show only real logged activity (no seeded fake scores in real-log lists).
- Duels between connected friends exchange live stat and score messages over the P2P channel.

## 6. Earning model and legal guardrails

- CaliFlex is **not** a cash-entry skill game. Users never pay an entry fee to win money.
- Sponsored challenges are brand promotions: a sponsor funds a reward pool for a public challenge. Reward settlement must follow local law and app-store policy before being enabled.
- UPI IDs are optional, private profile fields. They are masked in the UI, never broadcast in P2P `hello` or stat messages, and are only shared if the user chooses to reveal them for voluntary support or a sponsored payout.
- No health claims: form feedback is an estimate, not medical advice.

## 7. Release roadmap

| Milestone | Scope | Status |
|---|---|---|
| v0.1 | Train counters, run tracker, arena, social, onboarding, themes | Done |
| v0.2 | Rep engine v2 + tests, Trystero P2P connect, QR pairing, KUX PIXEL themes, global placeholders, Capacitor Android shell, CI-built APK, GitHub Pages site | Done |
| v0.3 | TURN fallback for strict NATs, release-signed APK, shareable challenge cards | Planned |
| v0.4 | Global room + global weekly leaderboard (backend design), sponsored challenge flow | Planned |
| v1.0 | iOS build, store listings, localization (Hindi + English) | Planned |

## 8. Engineering rules

- Rep engine logic is sacred: behavior changes require tests, and all 14+ tests must pass.
- Colors come from theme tokens only (no hard-coded palette values inside components).
- Mobile-first: target 375×812 viewport, touch targets at least 40 px, safe-area aware.
- Permissive licenses only (MIT / Apache-2.0 / BSD) for dependencies and copied code.
- Before every commit: `npx tsc --noEmit -p .`, `npm run test:engine`, `npm run build`.
