import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Check, Play, RotateCcw, Save, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { RepEngine, SKELETON, type EngineState, type Kind, type LM } from "../lib/repEngine";
import { RepEngine2 } from "../lib/repEngine2";
import { loadPose } from "../lib/pose";
import { Btn } from "../components/ui";
import { useStore } from "../store";
import { cn } from "../utils/cn";
import { buzz, sfxComplete, sfxCount, sfxGo, sfxPoseDone, sfxReject, sfxRep, sfxSquat, unlockAudio } from "../lib/audio";
import { LINES, speak, stopSpeaking } from "../lib/voice";
import { notifySetDone } from "../lib/notify";

/* ===========================================================================
   3-STEP FLOW
     STEP 1  CAMERA   — camera on, model load
     STEP 2  POSE     — voice bolta hai kya karna hai + zor se sound,
                        pose sahi hote hi "POSE DONE" pop
     STEP 3  GO       — 3·2·1 countdown phir real-time counting

   PERFORMANCE (purana lag yahin se tha):
     • detection 20 Hz pe throttle — rAF har frame pe model nahi chalata
     • detection chhote 320px canvas pe — full-res video pe model mehnga tha
     • HUD har frame DOM ref se update hota hai, React state NAHI
       (pehle har frame setSt() → 30-60 full re-render/sec = yahi lag tha)
     • getComputedStyle ek baar cache, har frame nahi
     • localStorage store me throttled
   ========================================================================= */

type Phase = "off" | "camera" | "posecheck" | "countdown" | "live";

// Switchable rep engines for local A/B testing: BEST (3D world angle +
// OneEuro + hysteresis, the research consensus), DISTANCE (normalized
// shoulder-wrist distance), LEGACY (original v1 engine).
type EngineChoice = "angle3d" | "distance" | "legacy";

function makeEngine(choice: EngineChoice, kind: Kind) {
  return choice === "legacy" ? new RepEngine(kind) : new RepEngine2(kind, { mode: choice });
}

const DET_W = 320; // detection canvas width — kitna sasta, utna fast
const DET_H = 240;
const DET_MS = 50; // 20 Hz

export default function Counter({ kind }: { kind: Kind }) {
  const { addSession, bump, clearLive, s } = useStore();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const detRef = useRef<HTMLCanvasElement | null>(null);
  const engine = useRef<RepEngine | RepEngine2>(new RepEngine2(kind, { mode: "angle3d" }));
  const raf = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const startedAt = useRef(0);
  const lastDet = useRef(0);
  const lastTs = useRef(-1);
  const soundRef = useRef(true);
  const hapticsRef = useRef(true);
  const streakRef = useRef(0);
  const lastRepAt = useRef(0);
  const poseOkSince = useRef(0);
  const poseBadSince = useRef(0);
  const spokenRef = useRef("");
  const lastSayAt = useRef(0);
  const engineModeRef = useRef<EngineChoice>("angle3d");
  const countdownEndsAt = useRef(0);
  const cdShown = useRef(0);

  // HUD refs — inke textContent hum directly badalte hain (React re-render zero)
  const hudCount = useRef<HTMLSpanElement>(null);
  const hudAngle = useRef<HTMLSpanElement>(null);
  const hudFps = useRef<HTMLSpanElement>(null);
  const hudTime = useRef<HTMLSpanElement>(null);
  const hudFeed = useRef<HTMLSpanElement>(null);
  const hudBar = useRef<HTMLDivElement>(null);

  const [phase, setPhase] = useState<Phase>("off");
  const [loading, setLoading] = useState("");
  const [err, setErr] = useState("");
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [sound, setSound] = useState(true);
  const [count, setCount] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [cd, setCd] = useState(0);
  const [poseDone, setPoseDone] = useState(false);
  const [showPosePop, setShowPosePop] = useState(false);
  const [engineChoice, setEngineChoice] = useState<EngineChoice>("angle3d");
  // loop ke andar fresh phase chahiye → ref mirror
  const phaseRef = useRef<Phase>("off");

  soundRef.current = s.settings.sound;
  hapticsRef.current = s.settings.haptics;
  engineModeRef.current = engineChoice;

  useEffect(() => {
    engine.current.reset(kind);
    setCount(0);
    setRejected(0);
  }, [kind]);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    stopSpeaking();
    countdownEndsAt.current = 0;
    cdShown.current = 0;
    setPhase("off");
    setShowPosePop(false);
    setPoseDone(false);
  }, []);

  useEffect(() => () => stop(), [stop]);

  /* ---------------- drawing ---------------- */
  const colors = useRef({ good: "#3ddc84", bad: "#ff4d4d", warn: "#ffd60a", mono: "monospace" });
  const readColors = () => {
    const css = getComputedStyle(document.documentElement);
    colors.current = {
      good: css.getPropertyValue("--mint").trim() || "#3ddc84",
      bad: css.getPropertyValue("--blood").trim() || "#ff4d4d",
      warn: css.getPropertyValue("--accent").trim() || "#ffd60a",
      mono: css.getPropertyValue("--font-px").trim() || "monospace",
    };
  };

  const draw = (lm: LM[] | null, w: number, h: number, st: EngineState) => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    if (!lm) return;
    const col = st.lastEvent === "reject" && performance.now() - st.lastEventAt < 700 ? colors.current.bad : st.formOk ? colors.current.good : colors.current.warn;
    ctx.lineCap = "butt"; // pixel look
    ctx.lineWidth = Math.max(3, w / 140);
    ctx.strokeStyle = col;
    for (const [a, b] of SKELETON) {
      const p = lm[a], q = lm[b];
      if (!p || !q || (p.visibility ?? 1) < 0.4 || (q.visibility ?? 1) < 0.4) continue;
      ctx.beginPath();
      ctx.moveTo(p.x * w, p.y * h);
      ctx.lineTo(q.x * w, q.y * h);
      ctx.stroke();
    }
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      const p = lm[i];
      if (!p || (p.visibility ?? 1) < 0.4) continue;
      const r = Math.max(3.5, w / 150);
      ctx.fillStyle = "#fff";
      ctx.fillRect(p.x * w - r, p.y * h - r, r * 2, r * 2); // square = pixel
    }
  };

  /* ---------------- per-rep feedback ---------------- */
  const onEvent = (st: EngineState) => {
    if (!st.lastEvent || st.lastEventAt === 0) return;
    if (st.lastEventAt === lastRepAt.current) return;
    lastRepAt.current = st.lastEventAt;
    if (st.lastEvent === "rep") {
      streakRef.current++;
      lastRepAt.current = st.lastEventAt;
      if (soundRef.current) (kind === "pushup" ? sfxRep : sfxSquat)(streakRef.current);
      if (hapticsRef.current) buzz(35);
      bump(kind === "pushup" ? "pushup" : "squat", 1, 0);
      setCount(st.count);
    } else {
      streakRef.current = 0;
      if (soundRef.current) sfxReject();
      if (hapticsRef.current) buzz([60, 40, 60]);
      setRejected(st.rejected);
    }
  };

  /* ---------------- pose-check state machine ---------------- */
  const say = (key: keyof typeof LINES, force = false) => {
    if (spokenRef.current === key && !force) return;
    // voice cooldown: feedback flicker must not restart speech every frame
    if (!force && performance.now() - lastSayAt.current < 1800) return;
    spokenRef.current = key;
    lastSayAt.current = performance.now();
    speak(LINES[key], { interrupt: true });
  };

  const tickPose = (st: EngineState, now: number) => {
    if (st.inPosition && st.formOk) {
      if (!poseOkSince.current) poseOkSince.current = now;
      poseBadSince.current = 0;
      say("checking");
      if (now - poseOkSince.current > 1100) {
        // POSE DONE
        setPoseDone(true);
        setShowPosePop(true);
        if (soundRef.current) sfxPoseDone();
        if (hapticsRef.current) buzz([90, 50, 90, 50, 160]);
        say("good", true);
        window.setTimeout(() => setShowPosePop(false), 1600);
        window.setTimeout(() => startCountdown(), 1200);
        return true;
      }
    } else {
      // grace window: 1-2 noisy frames must not reset pose-lock or spam voice
      if (!poseBadSince.current) poseBadSince.current = now;
      if (now - poseBadSince.current > 350) {
        poseOkSince.current = 0;
        if (!st.inPosition) say(st.feedback.includes("floor") || st.feedback.includes("plank") || st.feedback.includes("horizontal") ? "notFlat" : st.feedback.includes("hidden") ? "hidden" : "notFound");
        else say("hands");
      }
    }
    return false;
  };

  const finishCountdown = () => {
    if (soundRef.current) sfxGo();
    if (hapticsRef.current) buzz(120);
    say("go", true);
    engine.current.reset(kind);
    startedAt.current = Date.now();
    setCount(0);
    setRejected(0);
    lastRepAt.current = 0;
    setPhase("live");
  };

  // Deadline-based countdown driven from the rAF loop (tickCountdown).
  // Pehle setInterval tha: pose detection main thread block karta tha,
  // jis se timer aur beep dono atak-atak kar aate the.
  const startCountdown = () => {
    setPhase("countdown");
    setCd(3);
    cdShown.current = 3;
    countdownEndsAt.current = performance.now() + 2400;
    if (soundRef.current) sfxCount(3);
    if (hapticsRef.current) buzz(30);
  };

  const tickCountdown = (now: number) => {
    const remaining = countdownEndsAt.current - now;
    const n = remaining > 0 ? Math.ceil(remaining / 800) : 0;
    if (n === cdShown.current) return;
    cdShown.current = n;
    setCd(n);
    if (n > 0) {
      if (soundRef.current) sfxCount(n);
      if (hapticsRef.current) buzz(30);
    } else {
      finishCountdown();
    }
  };

  /* ---------------- camera + loop ---------------- */
  const startCamera = async (face = facing) => {
    setErr("");
    stop();
    unlockAudio();
    readColors();
    try {
      setLoading("CAMERA…");
      // Camera API sirf secure context (https / localhost) me milti hai.
      // LAN IP over HTTP par browser mediaDevices ko undefined kar deta hai —
      // cryptic TypeError ki jagah user ko clear reason dikhao.
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          `Camera blocked on insecure origin (${window.location.origin}). ` +
            `Open http://localhost:5173 via ADB reverse, or use HTTPS — browsers block camera on LAN-IP HTTP pages.`,
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play();
      setLoading("LOADING POSE MODEL…");
      const pose = await loadPose("lite");

      // detection ka chhota canvas (full-res pe model mehnga hota hai)
      if (!detRef.current) {
        const c = document.createElement("canvas");
        c.width = DET_W;
        c.height = DET_H;
        detRef.current = c;
      }
      const dctx = detRef.current.getContext("2d", { willReadFrequently: false })!;

      engine.current.reset(kind);
      startedAt.current = Date.now();
      setLoading("");
      setPhase("camera");
      setPoseDone(false);
      poseOkSince.current = 0;
      spokenRef.current = "";
      say("welcome", true);

      const loop = () => {
        const now = performance.now();

        // countdown ke time pose detection pause — main thread free rahega,
        // isliye 3·2·1 numbers aur unke beeps smooth/on-time aayenge
        if (phaseRef.current === "countdown") {
          tickCountdown(now);
          raf.current = requestAnimationFrame(loop);
          return;
        }

        // --- detection: 20 Hz throttle ---
        if (now - lastDet.current >= DET_MS && v.readyState >= 2 && v.videoWidth) {
          lastDet.current = now;
          const ts = v.currentTime * 1000;
          if (ts !== lastTs.current) {
            lastTs.current = ts;
            // video ko chhote canvas pe draw karke usi se detect karo
            // (aspect preserve: stretched canvas geometry bigaadta tha)
            const detH = Math.max(1, Math.round((DET_W * v.videoHeight) / v.videoWidth));
            if (detRef.current!.height !== detH) detRef.current!.height = detH;
            dctx.drawImage(v, 0, 0, DET_W, detH);
            let lm: LM[] | null = null;
            let feed: LM[] | null = null;
            try {
              const res = pose.detectForVideo(detRef.current!, now);
              lm = (res.landmarks?.[0] as LM[] | undefined) ?? null;
              // v2 engines 3D world landmarks se angle lete hain; legacy 2D image landmarks
              const world = (res.worldLandmarks?.[0] as LM[] | undefined) ?? null;
              feed = engineModeRef.current === "legacy" ? lm : (world ?? lm);
            } catch {
              lm = null;
              feed = null;
            }
            const st = engine.current.update(feed, now);
            draw(lm, v.videoWidth, v.videoHeight, st);

            // --- HUD: direct DOM, zero React re-render ---
            if (hudCount.current) hudCount.current.textContent = String(st.count);
            if (hudAngle.current) hudAngle.current.textContent = `${Math.round(st.angle)}°`;
            if (hudFeed.current && hudFeed.current.textContent !== st.feedback) hudFeed.current.textContent = st.feedback;
            if (hudBar.current) {
              const up = kind === "pushup" ? 150 : 160;
              const dn = kind === "pushup" ? 95 : 105;
              const p = Math.max(0, Math.min(1, (up + 20 - st.angle) / (up + 20 - (dn - 30))));
              hudBar.current.style.height = `${p * 100}%`;
            }

            if (phaseRef.current === "posecheck") tickPose(st, now);
            if (phaseRef.current === "live") onEvent(st);
          }
        }

        // --- clock: 4 Hz ---
        if (now - clockT > 250) {
          clockT = now;
          const el = Math.floor((Date.now() - startedAt.current) / 1000);
          if (hudTime.current) hudTime.current.textContent = `${String(Math.floor(el / 60)).padStart(2, "0")}:${String(el % 60).padStart(2, "0")}`;
        }
        raf.current = requestAnimationFrame(loop);
      };
      // fps counter apne loop me
      let clockT = performance.now();
      let fCount = 0;
      let fT = performance.now();
      const fpsLoop = () => {
        fCount++;
        const now = performance.now();
        if (now - fT >= 1000) {
          if (hudFps.current) hudFps.current.textContent = String(fCount);
          fCount = 0;
          fT = now;
        }
        if (raf.current) requestAnimationFrame(fpsLoop);
      };
      raf.current = requestAnimationFrame(loop);
      requestAnimationFrame(fpsLoop);
    } catch (e) {
      setLoading("");
      stop();
      const msg = e instanceof Error ? (e.name === "NotAllowedError" ? "CAMERA PERMISSION DENIED — allow camera access and try again" : e.message) : "CAMERA UNAVAILABLE";
      setErr(msg);
    }
  };

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  /* ---------------- controls ---------------- */
  const beginPoseCheck = () => {
    if (phase !== "camera") return;
    engine.current.reset(kind);
    poseOkSince.current = 0;
    spokenRef.current = "";
    setPoseDone(false);
    setPhase("posecheck");
    say("checking", true);
  };

  const save = () => {
    const total = count + rejected;
    if (total === 0) return;
    const secs = Math.floor((Date.now() - startedAt.current) / 1000);
    addSession({ type: kind, reps: count, rejected, durationSec: secs, src: "ai" });
    notifySetDone(kind === "pushup" ? "PUSH-UPS" : "SQUATS", count, rejected, `${Math.floor(secs / 60)}m ${secs % 60}s`);
    if (soundRef.current) sfxComplete();
    if (hapticsRef.current) buzz([120, 60, 120]);
    stop();
    clearLive();
    setCount(0);
    setRejected(0);
  };

  const reset = () => {
    engine.current.reset(kind);
    poseOkSince.current = 0;
    poseBadSince.current = 0;
    streakRef.current = 0;
    setCount(0);
    setRejected(0);
    startedAt.current = Date.now();
    setPhase("camera");
  };

  const switchEngine = (choice: EngineChoice) => {
    if (choice === engineChoice) return;
    setEngineChoice(choice);
    engine.current = makeEngine(choice, kind);
    lastRepAt.current = 0;
    streakRef.current = 0;
    setCount(0);
    setRejected(0);
  };

  const mirror = phase !== "off" && facing === "user";
  const step = phase === "off" || phase === "camera" ? 1 : phase === "posecheck" ? 2 : 3;

  return (
    <div>
      {/* ---------- step indicator ---------- */}
      <div className="flex items-center gap-1.5 mb-3">
        {["CAMERA", "POSE", "GO"].map((t, i) => (
          <div key={t} className="flex-1">
            <div className={cn("h-2 border-2", step > i ? "bg-accent border-accent" : step === i + 1 ? "bg-panel border-accent blink-soft" : "bg-panel border-line")} />
            <div className={cn("mt-1 font-mono text-[7px] tracking-[0.18em]", step >= i + 1 ? "text-accent" : "text-dust")}>
              {i + 1}. {t}
            </div>
          </div>
        ))}
      </div>

      {/* ---------- stage ---------- */}
      <div className={cn("relative overflow-hidden pixel-corners border-2 bg-black aspect-[3/4] sm:aspect-[4/3]", phase === "live" ? "border-accent" : "border-line")}>
        <div className="absolute inset-0 grid-bg opacity-40" />
        <video ref={videoRef} playsInline muted className={cn("absolute inset-0 w-full h-full object-cover pixelated", phase === "off" && "hidden", mirror && "-scale-x-100")} />
        <canvas ref={canvasRef} className={cn("absolute inset-0 w-full h-full", phase === "off" ? "hidden" : "object-cover", mirror && "-scale-x-100")} />

        {phase === "off" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-7">
            <div className="w-16 h-16 grid place-items-center border-2 border-line2 bg-panel mb-4">
              <Camera className="w-7 h-7 text-accent" />
            </div>
            <div className="font-mono text-[11px] mb-2">{kind === "pushup" ? "AI PUSH-UP COUNTER" : "AI SQUAT COUNTER"}</div>
            <p className="font-body text-lg text-dust max-w-xs leading-tight">
              Place the phone on the floor ~2m away, <b className="text-paper">side-on</b>. Full body in frame. Video never leaves this device.
            </p>
            {loading && <div className="mt-4 font-mono text-[9px] text-accent blink">{loading}</div>}
            {err && <div className="mt-4 font-body text-base text-blood max-w-xs">{err}</div>}
          </div>
        )}

        {phase !== "off" && (
          <>
            {/* top HUD */}
            <div className="absolute top-3 left-3 right-3 flex items-start justify-between pointer-events-none">
              <div className="flex items-center gap-2 bg-black/70 border-2 border-line2 px-2 py-1 font-mono text-[8px] text-paper">
                <span className="w-1.5 h-1.5 bg-blood blink" />
                LIVE · <span ref={hudFps}>0</span>FPS
              </div>
              <div className="bg-black/70 border-2 border-line2 px-2 py-1 font-mono text-[8px] text-paper">
                <span ref={hudTime}>00:00</span>
              </div>
            </div>

            {/* count */}
            <div className="absolute left-4 bottom-24 pointer-events-none">
              <span ref={hudCount} key={count} className={cn("text-7xl font-black leading-none text-paper tabular-nums", count > 0 && "pop")}>
                {count}
              </span>
              <div className="font-mono text-[8px] tracking-widest text-paper/70 mt-1">
                CLEAN · <span className="text-blood">{rejected} REJECT</span>
              </div>
            </div>

            {/* depth gauge */}
            <div className="absolute right-4 bottom-24 top-14 w-3 bg-panel2 border-2 border-line2 overflow-hidden pointer-events-none">
              <div ref={hudBar} className="absolute bottom-0 left-0 right-0 bg-accent transition-all duration-100" style={{ height: "0%" }} />
            </div>

            {/* angle */}
            <div className="absolute right-9 top-14 bg-black/70 border-2 border-line2 px-1.5 py-0.5 font-mono text-[8px] text-accent pointer-events-none">
              <span ref={hudAngle}>0°</span>
            </div>

            {/* feedback */}
            <div className="absolute left-3 right-3 bottom-3 pointer-events-none">
              <div className="bg-black/75 border-2 border-line2 px-3 py-2 flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                <span ref={hudFeed} className="font-body text-lg text-paper truncate leading-tight">
                  Get ready…
                </span>
              </div>
            </div>
          </>
        )}

        {/* ---------- STEP 1: camera ready overlay ---------- */}
        {phase === "camera" && (
          <div className="absolute inset-0 grid place-items-center bg-black/55 px-6 text-center">
            <div className="rise">
              <div className="font-mono text-[10px] tracking-[0.2em] text-accent mb-3">STEP 1 · CAMERA ON</div>
              <p className="font-body text-xl text-paper leading-tight mb-5 max-w-xs">
                Get <b className="text-accent">side-on</b> now — full body in frame. I'll call out when to set the pose.
              </p>
              <Btn onClick={beginPoseCheck}>
                <Play className="w-3.5 h-3.5" /> START POSE CHECK
              </Btn>
            </div>
          </div>
        )}

        {/* ---------- STEP 2: pose check ---------- */}
        {phase === "posecheck" && !poseDone && (
          <div className="absolute inset-x-3 top-12 pointer-events-none">
            <div className="bg-black/75 border-2 border-accent px-3 py-2.5 rise">
              <div className="font-mono text-[8px] tracking-[0.2em] text-accent mb-1">STEP 2 · POSE CHECK</div>
              <div className="font-body text-lg text-paper leading-tight">Plank position me aa — body ek seedhi line me</div>
            </div>
          </div>
        )}

        {/* ---------- POSE DONE pop ---------- */}
        {showPosePop && (
          <div className="absolute inset-0 grid place-items-center pointer-events-none">
            <div className="bg-accent text-onaccent px-6 py-5 text-center count-in pixel-corners">
              <Check className="w-12 h-12 mx-auto mb-2" strokeWidth={3} />
              <div className="font-mono text-[15px] tracking-wide">POSE DONE</div>
              <div className="font-body text-lg mt-1 opacity-80">Ab 3… 2… 1…</div>
            </div>
          </div>
        )}

        {/* ---------- STEP 3: countdown ---------- */}
        {phase === "countdown" && (
          <div className="absolute inset-0 grid place-items-center bg-black/60 pointer-events-none">
            <div key={cd} className="text-center count-in">
              <div className="text-[110px] leading-none font-black text-accent tabular-nums">{cd > 0 ? cd : "GO"}</div>
              <div className="font-mono text-[9px] tracking-[0.3em] text-paper mt-2">GET READY</div>
            </div>
          </div>
        )}

        {/* ---------- LIVE badge ---------- */}
        {phase === "live" && (
          <div className="absolute top-12 left-3 bg-mint text-onaccent px-2 py-1 font-mono text-[8px] tracking-widest pointer-events-none ring-pulse">COUNTING</div>
        )}
      </div>

      {/* ---------- engine switch (local A/B test) ---------- */}
      <div className="mt-3">
        <div className="font-mono text-[8px] tracking-[0.18em] text-dust mb-1.5">REP ENGINE — SWITCH TO COMPARE</div>
        <div className="grid grid-cols-3 gap-2">
          <Btn variant={engineChoice === "angle3d" ? "soft" : "ghost"} onClick={() => switchEngine("angle3d")}>BEST · 3D</Btn>
          <Btn variant={engineChoice === "distance" ? "soft" : "ghost"} onClick={() => switchEngine("distance")}>DISTANCE</Btn>
          <Btn variant={engineChoice === "legacy" ? "soft" : "ghost"} onClick={() => switchEngine("legacy")}>LEGACY</Btn>
        </div>
      </div>

      {/* ---------- controls ---------- */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {phase === "off" ? (
          <Btn onClick={() => startCamera()} disabled={!!loading}>
            <Camera className="w-3.5 h-3.5" /> {loading ? "…" : "START CAMERA"}
          </Btn>
        ) : (
          <Btn onClick={save} disabled={count + rejected === 0}>
            <Save className="w-3.5 h-3.5" /> FINISH &amp; SAVE
          </Btn>
        )}
        {phase !== "off" ? (
          <Btn variant="ghost" onClick={stop}>
            <CameraOff className="w-3.5 h-3.5" /> STOP
          </Btn>
        ) : (
          <Btn variant="ghost" onClick={() => startCamera()} disabled={!!loading}>
            <RotateCcw className="w-3.5 h-3.5" /> RETRY
          </Btn>
        )}
      </div>

      <div className="mt-2 flex gap-2">
        <Btn variant="soft" full onClick={reset} disabled={phase === "off"}>
          <RotateCcw className="w-3 h-3" /> RESET
        </Btn>
        <Btn
          variant="soft"
          onClick={() => {
            const f = facing === "user" ? "environment" : "user";
            setFacing(f);
            if (phase !== "off") startCamera(f);
          }}
        >
          <SwitchCamera className="w-3 h-3" /> {facing === "user" ? "FRONT" : "REAR"}
        </Btn>
        <Btn variant="soft" onClick={() => setSound(!sound)} aria-label="Sound">
          {sound ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
        </Btn>
      </div>

      <div className="mt-3 pixel-corners bg-panel border-2 border-line p-3">
        <div className="font-mono text-[8px] tracking-[0.18em] text-dust mb-2">REP COUNTS ONLY IF</div>
        <ul className="font-body text-base text-dust leading-snug space-y-0.5">
          <li>• elbow &lt; 95° at the bottom, full lockout &gt; 150° at the top</li>
          <li>• shoulder–hip–ankle line ≥ 150° (hip sag = reject)</li>
          <li>• body actually moves down (arm-only move = reject)</li>
          <li>• rep time 0.55–8s (bouncing = reject)</li>
          <li>• engine: {engineChoice === "angle3d" ? "BEST 3D (default)" : engineChoice === "distance" ? "DISTANCE" : "LEGACY"} — switch to compare</li>
        </ul>
      </div>
    </div>
  );
}
