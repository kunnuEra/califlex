# CaliFlex — AI Rep Arena

**Open-source, AI-verified calisthenics arena.** CaliFlex turns a phone camera into an on-device pose coach: it counts push-ups, squats and steps, rejects shallow or rushed reps with an anti-cheat rep engine, and lets friends connect directly over encrypted peer-to-peer chat — no accounts, no servers, no video uploads.

[![MIT License](https://img.shields.io/badge/license-MIT-ffd60a?style=flat-square)](LICENSE)
[![Latest APK](https://img.shields.io/badge/Android-APK%20download-3ddc84?style=flat-square&logo=android&logoColor=white)](https://github.com/kunnuEra/califlex/releases/latest)
[![Website](https://img.shields.io/badge/website-GitHub%20Pages-ffd60a?style=flat-square&logo=githubpages&logoColor=white)](https://kunnuera.github.io/califlex/)
[![Rep engine tests](https://img.shields.io/badge/rep%20engine%20tests-14%2F14%20passing-3ddc84?style=flat-square)](tests/)
[![React 19](https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![Capacitor 9](https://img.shields.io/badge/Capacitor-9-119eff?style=flat-square&logo=capacitor&logoColor=white)](capacitor.config.ts)

**Links:** [Website](https://kunnuera.github.io/califlex/) · [Download APK](https://github.com/kunnuEra/califlex/releases/latest/download/CaliFlex.apk) · [Releases](https://github.com/kunnuEra/califlex/releases) · [Architecture](docs/ARCHITECTURE.md) · [Blueprint](docs/BLUEPRINT.md) · [Issues](https://github.com/kunnuEra/califlex/issues)

---

## Download Android APK

Every push to `main` runs the [`Android APK`](.github/workflows/android.yml) workflow: it runs the rep engine tests, builds the single-file web app, syncs Capacitor, compiles a debug APK with Gradle, and publishes it to the rolling **`latest`** release.

**[Download CaliFlex.apk](https://github.com/kunnuEra/califlex/releases/latest/download/CaliFlex.apk)**

- Minimum: **Android 8.0 (API 26)**, camera required for rep counting (app also installs on devices without one).
- Sideload only: open the downloaded APK, allow **Install unknown apps** for your browser when Android asks, then install.
- The CI APK is a **debug** build signed with the debug keystore. A release-signed build is on the roadmap.
- The APK bundles the MediaPipe WASM runtime and the pose model, so AI inference works offline after install.

## Why CaliFlex

| | |
|---|---|
| **On-device pose AI** | MediaPipe Pose Landmarker tracks 33 body landmarks per frame with GPU → CPU fallback. Camera frames never leave the phone. |
| **Anti-cheat rep engine v2** | 3D joint angles, One-Euro landmark filtering, hysteresis state machine with 2-frame confirmation, range-of-motion and tempo gates, soft body-line scoring, and visibility hold instead of state resets. |
| **Push-ups · Squats · Run/Steps** | Auto-counted push-ups and squats, plus a step counter with accelerometer peak detection, GPS distance and shake/vehicle filtering. |
| **Arena, ranks and duels** | Free and sponsored challenges, real-log leaderboards, friend duels over P2P, XP rules and 7 ranks from Bronze to Legend. |
| **Direct P2P social** | WebRTC data channels via Trystero. Pair with a 6-digit code or a QR code; works across Wi-Fi and mobile data; DTLS end-to-end encrypted; chats and photos stay on the two devices. |
| **KUX PIXEL themes** | Six hand-tuned pixel themes (Yellow, Blood, Mint, Ice, Paper, Amber) with Press Start 2P + VT323, stepped-corner clip paths, CRT scanlines and hard offset shadows. |
| **Private by default** | No sign-up, no analytics, no backend. Profile, sessions, challenges and chats live in `localStorage` (`califlex.v2`) and IndexedDB (`califlex-media`) on the device. |
| **Native Android shell** | Capacitor 9 wraps the single-file web build with `https://localhost` origin (secure context for camera + WebCrypto), dark splash screen and adaptive pixel icon. |

## How it works

1. **Prop your phone** on the floor about 2 m away, side-on, with your whole body in frame.
2. **Tap PUSH-UPS, SQUATS or RUN / STEPS** in Train. The pose model feeds the rep engine; every clean rep updates XP, sound, voice and feedback toasts. Bad reps are rejected with a reason (depth, tempo, body line).
3. **Open Arena** to join or create challenges, track leaderboards and send friend duels. **Connect a friend** from Social with a 6-digit code or QR to chat P2P.

### Crew chat and reconnecting

- Share one Social QR/code with everyone in a crew; peers who join the same room can use its **Crew Chat**. Chat history is saved locally on each phone and stays visible while friends are offline. There is no server-side message history or offline delivery; peers need to be online together for new messages.
- The app remembers the last room and tries to reconnect when Social opens, so scanning again is normally unnecessary. **Disconnect** deliberately clears auto-reconnect.
- WebRTC tries direct connections with public STUN servers first and automatically falls back to free public TURN relays (UDP + TCP) when a direct route fails. For a dedicated/private relay, open **Network Options · TURN Relay** in Social and enter a TURN provider's URLs and credentials on both phones; manual TURN is appended to the built-in relays. TURN traffic is encrypted by WebRTC, but relay providers can observe connection metadata.

### Rep counting pipeline

```mermaid
flowchart LR
  Cam[Camera stream] --> Pose[MediaPipe Pose Landmarker<br/>WASM + GPU/CPU delegate]
  Pose --> Filt[One-Euro landmark filter]
  Filt --> Engine[Rep Engine v2<br/>angle3d / angle2d / distance]
  Engine -->|clean rep| Count[Counter + XP + sound + voice]
  Engine -->|rejected rep| Feed[Feedback toast + reason]
  Count --> Store[(Local store: localStorage + IndexedDB)]
  Store --> Arena[Arena: challenges, leaderboards, duels]
  Store --> P2P[P2P layer: Trystero + WebRTC]
  P2P <--> Friend[Friend's phone]
```

### Peer-to-peer connect (no PC, no server)

```mermaid
sequenceDiagram
  participant A as Phone A (host)
  participant R as Public Nostr relays
  participant B as Phone B (joiner)
  A->>R: Join room cf-123456 (password califlex:123456)
  B->>R: Join room cf-123456
  R-->>A: Peer joined
  A-->>B: WebRTC data channel (direct, DTLS encrypted)
  Note over A,B: Relays only exchange encrypted signaling. Chat, photos, typing, stats and duels flow phone to phone.
  A->>B: hello (name, handle, city, XP)
  B->>A: chat / photo / duel invite
```

- The host shows a QR payload `CALIFLEX-PAIR:123456` plus the 6-digit code; the joiner scans it (where `BarcodeDetector` is available) or types the code.
- Rooms are namespaced `cf-<code>` under app id `califlex-p2p-v1` with room password `califlex:<code>`.
- Signaling uses 12 public Nostr relays. ICE uses 7 public STUN servers plus 3 public TURN servers (UDP + TCP 3478), so strict-NAT/carrier pairs can connect through a relay when a direct route fails. Public TURN credentials are best-effort; add your own TURN in **Network Options** for guaranteed connectivity. See [Architecture → Limitations](docs/ARCHITECTURE.md#limitations).

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19, TypeScript 5.9, Tailwind CSS 4, lucide-react |
| Build | Vite 7 + `vite-plugin-singlefile` (one inlined `dist/index.html`, ~729 kB / 235 kB gzip) |
| Pose AI | `@mediapipe/tasks-vision` Pose Landmarker (`pose_landmarker_lite.task`, WASM runtime in `public/mediapipe/wasm`) |
| Rep logic | Custom TypeScript engines (`src/lib/repEngine.ts`, `src/lib/repEngine2.ts`) with synthetic-athlete tests |
| P2P | `trystero` 0.27 (Nostr signaling + WebRTC data channels), `qrcode` for themed pair QR |
| Native shell | Capacitor 9 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`) |
| CI / Releases | GitHub Actions, Node 24, Temurin JDK 21, Android SDK platform 37.0 + build-tools 37.0.0, Gradle 9, `gh release` |
| Docs site | Static pixel-styled site in `docs/` served by GitHub Pages |

## Project structure

```
.
├─ src/
│  ├─ App.tsx                 # shell: header, swipe pager, bottom nav
│  ├─ store.tsx               # local state, XP, tiers, challenges, persistence
│  ├─ theme.ts                # KUX PIXEL theme palettes + fonts
│  ├─ lib/
│  │  ├─ pose.ts              # MediaPipe loader + landmark loop (GPU → CPU)
│  │  ├─ repEngine.ts         # v1 engine: interfaces + angle/distance logic
│  │  ├─ repEngine2.ts        # v2 pipeline: 3D angles, One-Euro, FSM, gates
│  │  ├─ p2p.ts               # Trystero room wrapper, Wire protocol, peer state
│  │  ├─ qr.ts                # themed QR generation
│  │  ├─ media.ts             # camera + photo helpers
│  │  ├─ audio.ts / voice.ts  # sound effects + speech guidance
│  │  ├─ notify.ts            # system notification permission + toasts
│  │  └─ relay.ts             # legacy LAN relay client (only randomPairCode used)
│  ├─ sections/               # Train, Counter, RunTracker, Arena, Social, Profile
│  └─ components/             # ui primitives, onboarding, brand glyphs
├─ public/
│  ├─ mediapipe/wasm/         # self-hosted MediaPipe WASM runtime
│  └─ models/pose_landmarker_lite.task
├─ tests/                     # repEngine.test.ts (4) + repEngine2.test.ts (10)
├─ scripts/relay.mjs          # legacy LAN relay (not needed for connect)
├─ android/                   # Capacitor Android project (gradle, manifest, icons)
├─ docs/                      # GitHub Pages website + ARCHITECTURE.md + BLUEPRINT.md
├─ capacitor.config.ts
├─ .github/workflows/android.yml
└─ vite.config.ts
```

## Getting started

Requirements: **Node.js 24+** (Capacitor CLI 9 requires Node >= 24; CI uses Node 24), npm, and a modern browser. Camera access needs a **secure context** (`http://localhost` or HTTPS).

```bash
npm install
npm run dev          # http://localhost:5173
npm run test:engine  # rep engine self-test (14/14)
npm run build        # single-file dist/index.html
npm run preview      # serve the production build
```

`scripts/relay.mjs` and the `/pair/*` endpoints are legacy from the earlier LAN-relay design. The current app connects without any PC or server via Trystero. The relay script is kept for reference only.

### Rep engine tests

`npm run test:engine` bundles and runs both test files with `esbuild` + `node` (no test framework needed):

- **v1 (4 tests):** angle geometry, synthetic push-up athlete, shallow-rep rejection, squat counting.
- **v2 (10 tests):** 3D joint angles, One-Euro filtering + hysteresis, ROM/tempo gates, soft body-line scoring, visibility dropout hold, push-up + squat mode coverage, and cheat rejection (half reps, machine-gun tempo, sagging hips, no-lockout bounce).

## Android build

The APK is built in CI. To build locally you need **JDK 21**, **Android SDK platform 37 + build-tools 37.0.0**, and Gradle via the bundled wrapper:

```bash
npm run android:sync     # build web app + cap sync android
cd android
./gradlew assembleDebug  # output: app/build/outputs/apk/debug/app-debug.apk
```

On Windows use `gradlew.bat assembleDebug` (or `npm run android:apk`).

Android specifics:

- `capacitor.config.ts`: app id `com.califlex.app`, app name `CaliFlex`, `androidScheme: "https"`, dark background `#070707`.
- Manifest permissions: `INTERNET`, `CAMERA`, fine/coarse location, `ACTIVITY_RECOGNITION`, `VIBRATE`; camera and GPS are declared as optional features.
- Splash screen, WebView background and adaptive launcher icon are styled to the KUX PIXEL palette.

### Release workflow

[`.github/workflows/android.yml`](.github/workflows/android.yml) runs on pushes to `main`, `v*` tags and manual dispatch:

1. `npm ci` → `npm run test:engine` → `npm run build` → `npx cap sync android`
2. `./gradlew assembleDebug` and collects `out/CaliFlex.apk`
3. Uploads the `CaliFlex-apk` artifact
4. On `main`: creates or updates the rolling `latest` release with `CaliFlex.apk` (`--clobber`)
5. On `v*` tags: creates a versioned release marked latest

Stable download URL: `https://github.com/kunnuEra/califlex/releases/latest/download/CaliFlex.apk`

## Privacy and security

- **Camera frames stay on-device.** Pose inference runs in the browser/WebView via MediaPipe; no frame or landmark is uploaded.
- **No account, no backend.** Profile, workouts, challenges and chats are stored locally (`localStorage` key `califlex.v2`, IndexedDB `califlex-media`).
- **Chats are peer-to-peer.** Messages, photos, typing state, score updates and duel actions travel over WebRTC data channels (DTLS encrypted). Public Nostr relays only see encrypted room discovery metadata.
- **Pair code is the room key.** Six digits protect room discovery; treat it like a one-time passcode.
- **UPI IDs are private** — masked in the UI and never sent over P2P `hello` or stat messages.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full data-flow and threat-model notes.

## Roadmap

- [x] Push-up / squat counting with anti-cheat rep engine v2 + tests
- [x] Run / steps tracker (accelerometer + GPS, shake/vehicle filter)
- [x] Arena challenges, real-log leaderboards, ranks, friend duels
- [x] Trystero P2P connect with 6-digit code + QR (no PC / relay required)
- [x] KUX PIXEL themes, Capacitor Android shell, CI-built APK release
- [ ] Global room chat (currently shown as COMING SOON in-app)
- [ ] Global weekly leaderboard (currently shown as COMING SOON in-app)
- [ ] Sponsored challenges and reward settlement flow
- [x] Automatic TURN relay fallback for strict NAT networks (plus manual TURN option)
- [ ] Release-signed APK (keystore in CI secrets) and Play Store track
- [ ] iOS build

Product details, the earning model and legal guardrails are in [docs/BLUEPRINT.md](docs/BLUEPRINT.md).

## Legal and safety notes

- CaliFlex is a fitness toy and open-source project, **not a medical device**. Form feedback and rep counts are estimates; stop if you feel pain and consult a professional.
- The app does **not** run cash-entry skill games. Sponsored challenges are intended as brand promotions; reward handling must follow local law and store policy before shipping.
- UPI IDs are optional, private profile fields shown only when the user reveals them for voluntary support or sponsored payouts.

## Developer

Built and maintained by **Kunal** ([@kunnuEra](https://github.com/kunnuEra)).

- Website: https://kunnuera.github.io/califlex/
- Repository: https://github.com/kunnuEra/califlex
- Issues and feature ideas: https://github.com/kunnuEra/califlex/issues

Contributions are welcome: open an issue or PR with a short description, run `npx tsc --noEmit -p .`, `npm run test:engine` and `npm run build` before submitting, and keep the rep engine behavior covered by tests.

## License

[MIT](LICENSE) © 2026 Kunal (kunnuEra)
