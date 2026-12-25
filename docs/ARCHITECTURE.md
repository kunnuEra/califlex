# CaliFlex Architecture

This document describes how CaliFlex is put together: the runtime layers, the rep engine, the P2P protocol, storage, packaging and the release pipeline.

## 1. System overview

CaliFlex is a single-page React application compiled into one inlined `dist/index.html` by Vite + `vite-plugin-singlefile`. It runs in a mobile browser (secure context required for camera + WebCrypto) or inside a Capacitor 9 Android WebView served from `https://localhost`.

```mermaid
flowchart TB
  subgraph UI["UI shell (React 19)"]
    Header[Header: logo, tier badge, avatar]
    Train["Train: rep counters, Run/Steps, sessions"]
    Counter["Counter overlay: live camera + skeleton + feedback"]
    Arena["Arena: challenges, leaderboards, duels"]
    Social["Social: P2P connect, chats, profile"]
    Run["RunTracker: accelerometer + GPS"]
    Store["store.tsx: state, XP, tiers, persistence"]
  end

  subgraph AI["On-device AI"]
    Cam[getUserMedia camera] --> MediaPipe[MediaPipe Pose Landmarker<br/>WASM + GPU/CPU]
    MediaPipe --> R1[repEngine v1<br/>types, geometry helpers]
    MediaPipe --> R2[repEngine v2<br/>One-Euro + FSM + gates]
  end

  subgraph NET["Networking"]
    Trystero[Trystero room wrapper<br/>src/lib/p2p.ts]
    WebRTC[WebRTC DataChannel<br/>DTLS encrypted]
    Nostr[Public Nostr relays<br/>signaling only]
    Trystero --> WebRTC
    Trystero -. signaling .-> Nostr
  end

  subgraph NATIVE["Android shell"]
    Cap[Capacitor 9 BridgeActivity]
    Manifest[Manifest permissions + adaptive icon + dark splash]
  end

  Train --> Cam
  Train --> R2
  Counter --> R2
  R2 --> Store
  Run --> Store
  Arena --> Store
  Social --> Store
  Arena <--> Trystero
  Social <--> Trystero
  Store --> LS[(localStorage califlex.v2)]
  Store --> IDB[(IndexedDB califlex-media)]
  Cap --> UI
```

### Module map

| Path | Responsibility |
|---|---|
| `src/App.tsx` | App shell: header, three-page horizontal swipe pager (Train / Arena / Social), bottom nav, audio/voice unlock, onboarding gate |
| `src/store.tsx` | Context store: profile, totals, sessions, challenges, leaderboards, chats, settings, theme; persistence to `localStorage` (`califlex.v2`); XP rules and tier helpers |
| `src/theme.ts` | Six KUX PIXEL theme palettes (`kuxyellow`, `kuxblood`, `kuxmint`, `kuxice`, `kuxpaper`, `kuxamber`) as CSS variables + font stacks |
| `src/lib/pose.ts` | Loads MediaPipe `FilesetResolver` + `PoseLandmarker` from `/mediapipe/wasm` and `/models/pose_landmarker_lite.task`; runs the video frame loop with GPU delegate and CPU fallback |
| `src/lib/repEngine.ts` | Engine v1: shared types (`LM`, `EngineState`, `Kind`), geometry helpers, baseline push-up/squat state machine, synthetic athlete used by tests |
| `src/lib/repEngine2.ts` | Engine v2: 3D joint angles, One-Euro filters, hysteresis FSM, ROM/tempo gates, body-line score, visibility hold; modes `angle3d` (default), `angle2d`, `distance` |
| `src/lib/p2p.ts` | Singleton `P2P` wrapper around Trystero `joinRoom`; subscribe/emit handlers, `Wire` protocol, peer registry, hello exchange, status machine |
| `src/lib/qr.ts` | Themed QR image generation (`qrcode`) for `CALIFLEX-PAIR:<code>` |
| `src/lib/media.ts` | Camera stream acquisition and photo data-URL helpers |
| `src/lib/audio.ts`, `src/lib/voice.ts` | WebAudio SFX (rep, reject, countdown, chat) and speech guidance |
| `src/lib/notify.ts` | Notification permission flow and toast dispatch |
| `src/lib/relay.ts`, `scripts/relay.mjs` | Legacy LAN relay (HTTP `/pair/*` + WebSocket). Only `randomPairCode()` is still imported by `Social.tsx` |
| `src/sections/Train.tsx` | Counters (push-ups, squats, steps), activity picker, recent sessions, XP rules |
| `src/sections/Counter.tsx` | Full-screen camera counter: video, landmark overlay, rep state, form feedback |
| `src/sections/RunTracker.tsx` | Accelerometer peak step detection + GPS distance + shake/vehicle filtering |
| `src/sections/Arena.tsx` | Challenge creation/join, leaderboard, duel offers/scores over P2P, global weekly leaderboard placeholder (COMING SOON) |
| `src/sections/Social.tsx` | P2P connect (QR + 6-digit), peer/room list, direct chat with text/photo, global room placeholder (COMING SOON) |
| `src/sections/Profile.tsx` | Profile editing (avatar, name, handle, city, private UPI), KUX theme picker, sound/voice/notification toggles, about |
| `src/components/` | `ui.tsx` primitives (buttons, cards, sheets, toggles, toasts), `Onboarding.tsx`, `Logos.tsx` brand glyphs |

## 2. Pose pipeline

1. `getUserMedia({ video: { facingMode: "environment" } })` feeds a hidden `<video>` element. The camera is started only while a counter is open and runs only in a secure context.
2. `src/lib/pose.ts` resolves the MediaPipe WASM runtime from `/mediapipe/wasm` and loads `/models/pose_landmarker_lite.task` with `runningMode: "VIDEO"` and delegate `"GPU"`, falling back to `"CPU"` on failure.
3. Each animation frame runs `detectForVideo(video, timestamp)`, producing 33 normalized landmarks with `x`, `y`, `z` (world/relative depth) and `visibility`.
4. Landmarks are passed to `RepEngine2.update(landmarks, timestampMs)`. The engine is pure TypeScript with no DOM dependency, so the same code runs in Node for tests.
5. The Counter overlay draws the skeleton and exposes engine state: phase (`up` / `down` / idle), current rep count, last feedback string, and reject reasons.

### MediaPipe assets

| Asset | Location | Size (approx.) |
|---|---|---|
| WASM runtime (2 builds + JS glue) | `public/mediapipe/wasm/` | 14.1 MB × 2 + 0.3 MB |
| Pose Landmarker Lite model | `public/models/pose_landmarker_lite.task` | 5.5 MB |

`pose.ts` currently references these with absolute paths (`/mediapipe/wasm`, `/models/pose_landmarker_lite.task`). That works at the web root, in the Vite dev server, and inside Capacitor (`https://localhost/`). Hosting the built app under a sub-path (for example `/califlex/app/`) requires making these paths `import.meta.env.BASE_URL`-aware and setting Vite `base` accordingly.

## 3. Rep Engine v2

Design goals: count honest full-range reps, reject shortcuts, and stay stable when landmarks flicker.

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> DOWN: angle moves below downThr for 2 frames
  DOWN --> UP: angle rises above upThr for 2 frames
  UP --> DOWN: next descent begins
  DOWN --> IDLE: long visibility loss (>1.5s)
  UP --> IDLE: long visibility loss (>1.5s)
  note right of UP
    On DOWN to UP transition:
    ROM gate + tempo gate + soft body-line score
    -> count() or reject(reason)
  end note
```

Key mechanisms in `src/lib/repEngine2.ts`:

- **3D joint angles** — angles are computed from landmark `(x, y, z)` via `angle3D`. 2D image-space angles drift on side views (pose-rep-counting literature reports up to ~43° drift), so 3D is the default (`angle3d`). `angle2d` and `distance` (shoulder–wrist distance normalized by torso length) remain selectable for experiments.
- **One-Euro filter** — each landmark coordinate is filtered with a One-Euro filter (Casiez, Roussel & Vogel, CHI 2012; `minCutoff = 2.5 Hz`, `beta = 0.8`, `dCutoff = 1.0`), tuned on a synthetic athlete so jitter is removed without delaying the lockout phase. Low-visibility points (`visibility < 0.2`) reuse the previous value.
- **Both sides averaged** — left and right arm (shoulder–elbow–wrist) or leg (hip–knee–ankle) angles are averaged when visible, with best-side fallback when one side is occluded.
- **Hysteresis FSM with 2-frame confirmation** — a transition only fires when the filtered angle stays past `downThr` / `upThr` for two consecutive frames. This kills single-frame noise.
- **ROM gate** — the rep must travel through a real range of motion (flex below the down threshold and extend past lockout, lenient lockout band of `ext - 20°` accepted immediately for incomplete final lockouts).
- **Tempo gate** — reps that are too fast (bouncing / hand-waving) or too slow to complete lockout are rejected.
- **Soft form score** — body line (shoulders–hips–ankles for push-ups, shoulders–hips–knees for squats, measured as tilt away from horizontal/vertical in 3D) is accumulated as a bad-frame ratio instead of a hard per-frame failure, so one noisy frame cannot kill a valid rep.
- **Visibility hold** — if key landmarks drop out, the engine holds the last angle/state; after a long loss (~1.5 s) it returns to idle with the prompt "No body detected — step back so your full body is visible".

Rejection reasons surface through `EngineState.feedback` and the Counter overlay ("body line broke (hips)", "chest collapsed", "shallow rep", etc.).

### Tests

`tests/repEngine.test.ts` (4 tests) and `tests/repEngine2.test.ts` (10 tests) drive synthetic landmark sequences through both engines. `npm run test:engine` bundles each file with esbuild and runs them with Node. CI executes the same command before every APK build, so a regression in counting logic fails the Android workflow.

## 4. P2P networking (`src/lib/p2p.ts`)

CaliFlex uses [Trystero](https://github.com/dmotz/trystero) (MIT) with the **Nostr** strategy: peers find each other through 12 public Nostr relays, then open direct WebRTC data channels. If a direct route fails (strict carrier NAT/CGNAT), ICE falls back to built-in public TURN relays, and a user-configured TURN relay can be appended via Network Options. No project server, no PC and no port forwarding are required.

| Parameter | Value |
|---|---|
| Trystero app id | `califlex-p2p-v1` |
| Room name | `cf-<6 digits>` |
| Room password | `califlex:<6 digits>` |
| Trystero action | `wire` (single multiplexed action) |
| QR payload | `CALIFLEX-PAIR:<6 digits>` |
| Valid code format | `/^\d{6}$/` |
| Security context | Required (HTTPS, localhost, or Capacitor `https://localhost`) |
| Signaling relays | 12 public Nostr relays (`relayConfig.urls`) |
| ICE servers | 7 public STUN + 3 public TURN (UDP/TCP 3478); optional user TURN appended |

```mermaid
sequenceDiagram
  participant Host as Phone A (host)
  participant Relay as Public Nostr relays
  participant Guest as Phone B (joiner)
  Host->>Host: randomPairCode() -> 6 digits
  Host->>Relay: joinRoom(cf-code, password califlex:code)
  Host->>Host: render QR CALIFLEX-PAIR:code + show code
  Guest->>Guest: scan/tap SCAN QR (BarcodeDetector) or type code
  Guest->>Relay: joinRoom(cf-code, password califlex:code)
  Relay-->>Host: onPeerJoin(peerId)
  Host->>Guest: sendHelloTo(peerId)
  Guest->>Host: hello
  Host-->>Guest: hello
  Note over Host,Guest: Direct WebRTC DataChannel now carries all wire messages
  Host->>Guest: chat (targeted) / typing / read / stat / duel
```

### Wire protocol

One Trystero action (`wire`) carries a discriminated union:

| `t` | Payload | Purpose |
|---|---|---|
| `hello` | `id`, `name`, `handle`, `city?`, `state?`, `xp?` | Identity + stats exchange right after a peer joins |
| `chat` | `id`, `to`, `text?`, `img?`, `at` | Direct text or photo message (photo sent as data URL) |
| `typing` | `to`, `on` | Typing indicator |
| `read` | `to` | Read receipt hint |
| `stat` | `pushup`, `squat`, `steps`, `xp` | Live stat sync for duels |
| `duel` | `id`, `action` (`offer` / `accept` / `reject` / `score` / `end`), `metric?`, `goal?`, `score?` | Arena duel lifecycle |

Implementation notes:

- `P2P` is a module singleton so **both** `Social.tsx` and `Arena.tsx` subscribe to the same connection. `subscribe(handlers)` immediately replays the current `status` and peer list, then streams updates; `setHandlers` is kept as a legacy single-handler alias.
- On `hello`, the peer is stored in a `Map<peerId, PeerInfo>`, `onPeers` is emitted, status flips to `online`, and an `onWire({ t: "hello", id: peerId, ... })` notification is emitted **only for newly discovered peers** (so reconnect loops do not re-fire join toasts).
- `action.send(data, { target })` is used for targeted chat; `hello` and stat messages go to all peers.
- A generation counter (`joinGen`) ignores late callbacks from a closed room.
- Status values: `idle`, `waiting`, `connecting`, `online`, `error`; `relay-failed` and `identity-failed` errors map to `error` with a user-facing message.
- `close()` leaves the room, clears peers and resets state.

### Connect UX

- **CREATE QR CODE** generates a random 6-digit code, joins the room, renders a themed QR (`qrcode`) and displays the digits.
- **SCAN QR** uses the browser `BarcodeDetector` API (`qr_code`) with the camera when available; otherwise the UI tells the user to type the 6-digit code.
- The **6-digit input + JOIN** path auto-connects both host and joiner to the same room without needing signaling role differences.
- **CANCEL** closes the room while waiting; **DISCONNECT** appears when online.

## 5. Storage

| Store | Key / DB | Contents |
|---|---|---|
| `localStorage` | `califlex.v2` | Onboarded flag, profile (name, handle, avatar, city, state, private UPI), totals, sessions, challenges, chats, settings (theme, sound, voice, notifications), XP-derived tiers |
| IndexedDB | `califlex-media` | Larger binary/blob media (photos) that do not fit comfortably in `localStorage` |
| In-memory (module singleton) | — | Active P2P room/peers, running pose engine and camera loop |

Nothing is synced to a server. Clearing site data (or Android app storage) wipes the profile and chats.

## 6. Theming: KUX PIXEL

`src/theme.ts` defines six themes; the default is `kuxyellow` ("KUX YELLOW", tag "WEBKUX CLASSIC"). Each theme overrides CSS custom properties, while geometry and typography stay fixed:

| Variable | Default (`kuxyellow`) | Role |
|---|---|---|
| `--bg` | `#070707` | Page background |
| `--panel` / `--panel2` | `#101010` / `#161616` | Cards, nested panels |
| `--line` / `--line2` | `#292929` / `#3a3a3a` | Borders, dividers |
| `--paper` | `#f2eede` | Primary text |
| `--dust` | `#98917a` | Secondary text |
| `--blood` | `#ff4d4d` | Errors, reject |
| `--mint` | `#3ddc84` | Success, P2P online |
| `--accent` / `--accentHot` / `--accentDim` | `#ffd60a` / `#ffe14d` / `#8a7300` | Brand accent |
| `--onaccent` / `--accent2` | `#070707` / `#3ddc84` | Text on accent, secondary accent |

Typography: `Press Start 2P` for display/UI labels, `VT323` for body copy. Visual signature: zero border-radius (stepped-corner `clip-path` notches), CRT scanline overlay, hard offset shadows, 2 px borders.

## 7. Packaging and release pipeline

### Web build

`vite.config.ts` uses `@vitejs/plugin-react`, `@tailwindcss/vite` and `vite-plugin-singlefile`. Output is a single `dist/index.html` (~729 kB, ~235 kB gzip) plus copied `public/` assets (MediaPipe WASM + model, ~34 MB).

### Android (Capacitor 9)

- `capacitor.config.ts`: `appId: "com.califlex.app"`, `appName: "CaliFlex"`, `webDir: "dist"`, `server.androidScheme: "https"`, `backgroundColor: "#070707"`.
- `android/` is a standard Gradle project generated by `npx cap add android`: minSdk 26, compileSdk/targetSdk 37, AGP 9.4.1, Gradle 9.8.2, `versionName "0.2.0"`.
- Manifest declares `INTERNET`, `CAMERA`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACTIVITY_RECOGNITION`, `VIBRATE`; `<uses-feature>` marks camera, autofocus and GPS as `required="false"`.
- Launch theme and WebView background are `#070707`; the adaptive launcher icon uses a yellow `CaliGlyph` vector on black (`res/drawable/ic_launcher_califlex.xml`).
- `android/.gitignore` excludes copied web assets, generated configs, Gradle outputs and keystores, so the repo only tracks source configuration.

### GitHub Actions (`.github/workflows/android.yml`)

```mermaid
flowchart LR
  Push[Push to main / v* tag / dispatch] --> Node[npm ci]
  Node --> Tests[npm run test:engine 14/14]
  Tests --> Build[npm run build]
  Build --> Sync[npx cap sync android]
  Sync --> Gradle[./gradlew assembleDebug]
  Gradle --> APK[out/CaliFlex.apk]
  APK --> Artifact[actions/upload-artifact]
  APK --> Rel{ref?}
  Rel -->|main| Latest[Create/update release tag latest<br/>asset CaliFlex.apk]
  Rel -->|v* tag| Tagged[Versioned release with asset]
```

- Runner: `ubuntu-latest` with Temurin JDK 21, Node 24 (Capacitor CLI 9 requires Node >= 24), and Android SDK packages installed with the preinstalled SDK's `sdkmanager`. The workflow resolves versioned SDK package ids dynamically (for example `platforms;android-37.0`, falling back to the latest available platform/build-tools) and aligns `compileSdk`/`targetSdk`/`buildToolsVersion` before Gradle runs.
- `permissions: contents: write` lets the workflow create releases with `GH_TOKEN: ${{ github.token }}`.
- Rolling `latest` release is edited/uploaded in place with `--clobber`, so `https://github.com/kunnuEra/califlex/releases/latest/download/CaliFlex.apk` stays stable.
- The APK is a debug build (debug keystore) for sideloading. Release signing is a roadmap item and will require keystore secrets in the repository settings.

### GitHub Pages

The `docs/` folder is a self-contained static site (`docs/index.html`, `docs/.nojekyll`) served from the `main` branch `/docs` directory at `https://kunnuera.github.io/califlex/`. It does not require a build step.

## 8. Limitations

- **Public TURN is best-effort.** Direct connections use STUN; when a direct route fails the app falls back to free public TURN relays (UDP + TCP 3478). Those credentials belong to third parties and may rotate or be unreachable on some carriers. Add your own TURN relay in **Network Options** for guaranteed connectivity (for example self-hosted coturn). Relay providers can observe connection metadata, but WebRTC traffic stays DTLS-encrypted.
- **Legacy WebView polyfills.** `index.html` polyfills `Promise.withResolvers`, `AbortSignal.any`, `crypto.randomUUID` and `Array.prototype.toSorted` so older Android System WebViews (Chromium < 119) can run Trystero.
- **Global room and global weekly leaderboard are placeholders.** Both are labeled COMING SOON in the UI; they need a shared backend or relayed mesh, which the project intentionally avoids today.
- **`BarcodeDetector` support varies.** In-app QR scanning works in Chromium-based browsers/WebViews that expose it; elsewhere the user types the 6-digit code.
- **Absolute asset paths.** `src/lib/pose.ts` assumes the app is served from the origin root (see §2). Sub-path hosting needs `BASE_URL`-relative paths.
- **Debug-signed APK only.** CI artifacts are debug builds; installing a later release-signed build over an existing debug install may require uninstalling first.
- **Single-file web bundle.** `vite-plugin-singlefile` inlines JS/CSS into `index.html`; the app still fetches MediaPipe WASM/model assets from `public/` at runtime, so they must be served alongside `index.html`.
- **Legacy relay code.** `scripts/relay.mjs` and most of `src/lib/relay.ts` are unused by the current connect flow and kept for reference.

## 9. Verification checklist

Run before every commit or PR:

```bash
npx tsc --noEmit -p .   # type check
npm run test:engine     # rep engine + chat/TURN config tests
npm run build           # single-file production build
npm run android:sync    # build + cap sync (when touching android/ or config)
```

CI additionally compiles the APK and publishes the release on `main`.
