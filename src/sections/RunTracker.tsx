import { useCallback, useEffect, useRef, useState } from "react";
import { Footprints, MapPin, Pause, Play, Save, Smartphone, Sun, TriangleAlert } from "lucide-react";
import { Btn } from "../components/ui";
import { useStore } from "../store";
import { cn } from "../utils/cn";
import { buzz } from "../lib/audio";
import { notify } from "../lib/notify";

/* ===========================================================================
   RUN / STEPS TRACKER
   • Accelerometer peak detection (250ms refractory → max ~4 steps/sec)
   • GPS distance + shake/vehicle filter
   • Live track polyline (canvas)
   • Wake Lock — screen off na ho taaki counting ruke
   • Background best-effort: app background me ho toh JS throttle hota hai,
     isliye resume par elapsed time se catch-up + last known state restore.
     (True background = native app/Capacitor chahiye — browser limit hai.)
   ========================================================================= */

function haversine(a: Pt, b: Pt) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

interface Pt {
  lat: number;
  lon: number;
}

export default function RunTracker() {
  const { addSession, bump, clearLive, s } = useStore();
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState(0);
  const [km, setKm] = useState(0);
  const [sec, setSec] = useState(0);
  const [msg, setMsg] = useState("");
  const [suspicious, setSuspicious] = useState(0);
  const [gpsOn, setGpsOn] = useState(false);
  const [wakeOn, setWakeOn] = useState(false);
  const [bgLost, setBgLost] = useState(false);

  const canvas = useRef<HTMLCanvasElement>(null);
  const st = useRef({
    lp: 9.8,
    avg: 9.8,
    last: 0,
    above: false,
    lastPos: null as Pt | null,
    watch: 0,
    path: [] as Pt[],
    t0: 0,
    pausedAt: 0,
    wake: null as unknown as WakeLockSentinel | null,
  });

  /* ---- live path draw ---- */
  const drawPath = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const w = (c.width = c.clientWidth * 2);
    const h = (c.height = c.clientHeight * 2);
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    const pts = st.current.path;
    if (pts.length < 2) {
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--dust").trim() || "#98917a";
      ctx.font = "20px monospace";
      ctx.fillText(pts.length ? "ACQUIRING GPS…" : "NO GPS PATH YET", 16, h / 2);
      return;
    }
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const p of pts) {
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
      minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
    }
    const pad = 24;
    const sx = (w - pad * 2) / Math.max(1e-6, maxLon - minLon);
    const sy = (h - pad * 2) / Math.max(1e-6, maxLat - minLat);
    const s2 = Math.min(sx, sy);
    const ox = pad + ((w - pad * 2) - (maxLon - minLon) * s2) / 2;
    const oy = pad + ((h - pad * 2) - (maxLat - minLat) * s2) / 2;
    const css = getComputedStyle(document.documentElement);
    ctx.strokeStyle = css.getPropertyValue("--accent").trim() || "#ffd60a";
    ctx.lineWidth = 5;
    ctx.lineJoin = "miter";
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = ox + (p.lon - minLon) * s2;
      const y = h - (oy + (p.lat - minLat) * s2);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    // start + current marker
    const last = pts[pts.length - 1];
    const lx = ox + (last.lon - minLon) * s2;
    const ly = h - (oy + (last.lat - minLat) * s2);
    ctx.fillStyle = css.getPropertyValue("--mint").trim() || "#3ddc84";
    ctx.fillRect(lx - 8, ly - 8, 16, 16);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const el = Math.floor((Date.now() - st.current.t0) / 1000);
      setSec(el);
      drawPath();
    }, 500);
    return () => window.clearInterval(id);
  }, [running, drawPath]);

  /* ---- motion + gps ---- */
  useEffect(() => {
    if (!running) return;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const m = Math.hypot(a.x, a.y ?? 0, a.z ?? 0);
      const o = st.current;
      o.lp = o.lp * 0.8 + m * 0.2;
      o.avg = o.avg * 0.98 + o.lp * 0.02;
      const thr = o.avg + 1.2;
      const now = performance.now();
      if (!o.above && o.lp > thr) {
        o.above = true;
        if (now - o.last > 250) {
          if (o.lp > o.avg + 12) setSuspicious((x) => x + 1);
          else {
            setSteps((x) => x + 1);
            bump("steps", 1); // live profile update
            if (s.settings.haptics) buzz(12);
          }
          o.last = now;
        }
      } else if (o.above && o.lp < o.avg) o.above = false;
    };
    window.addEventListener("devicemotion", onMotion);

    if ("geolocation" in navigator) {
      o_watch();
    }
    function o_watch() {
      st.current.watch = navigator.geolocation.watchPosition(
        (p) => {
          if (p.coords.accuracy > 30) return;
          setGpsOn(true);
          setBgLost(false);
          const o = st.current;
          const cur = { lat: p.coords.latitude, lon: p.coords.longitude };
          if (o.lastPos) {
            const d = haversine(o.lastPos, cur);
            const speed = p.coords.speed ?? 0;
            if (speed > 12) setSuspicious((x) => x + 1);
            else if (d > 0.003) setKm((k) => k + d);
          }
          o.lastPos = cur;
          // path thin karo (har point nahi)
          const path = o.path;
          if (!path.length || haversine(path[path.length - 1], cur) > 0.004) {
            path.push(cur);
            if (path.length > 800) path.splice(0, path.length - 800);
          }
        },
        () => {
          setGpsOn(false);
          setMsg("GPS NOT FOUND — steps will still be counted");
        },
        { enableHighAccuracy: true, maximumAge: 1000 },
      );
    }
    return () => {
      window.removeEventListener("devicemotion", onMotion);
      navigator.geolocation?.clearWatch(st.current.watch);
    };
  }, [running, bump, s.settings.haptics]);

  /* ---- wake lock ---- */
  const toggleWake = async () => {
    try {
      if (st.current.wake) {
        await st.current.wake.release();
        st.current.wake = null;
        setWakeOn(false);
        return;
      }
      const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<WakeLockSentinel> } };
      if (!nav.wakeLock) return setMsg("WAKE LOCK NOT SUPPORTED IN THIS BROWSER");
      st.current.wake = await nav.wakeLock.request("screen");
      setWakeOn(true);
      st.current.wake.addEventListener?.("release", () => setWakeOn(false));
    } catch {
      setMsg("WAKE LOCK FAIL — battery saver on ho sakta hai");
    }
  };

  /* ---- background best-effort: resume par sync ---- */
  useEffect(() => {
    const onVis = () => {
      if (!running) return;
      if (document.hidden) {
        st.current.pausedAt = Date.now();
      } else {
        const gap = Date.now() - (st.current.pausedAt || Date.now());
        if (gap > 8000) {
          setBgLost(true);
          // background me JS throttled tha — user ko sach batao
          notify("Background tracking was slowed", `Sensor was throttled for ${Math.round(gap / 1000)}s. Steps may be undercounted.`, { kind: "warn" });
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [running]);

  useEffect(() => () => void st.current.wake?.release(), []);

  const start = async () => {
    setMsg("");
    const DM = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DM?.requestPermission === "function") {
      try {
        const r = await DM.requestPermission();
        if (r !== "granted") return setMsg("MOTION PERMISSION DENIED");
      } catch {
        return setMsg("Tap to enable motion access on iOS");
      }
    }
    if (!("ondevicemotion" in window)) setMsg("NO MOTION SENSOR ON THIS DEVICE — can't test on desktop");
    if (sec === 0) st.current.t0 = Date.now();
    else st.current.t0 = Date.now() - sec * 1000;
    setRunning(true);
  };

  const pause = () => setRunning(false);

  const pace = km > 0.05 ? sec / 60 / km : 0;
  const spd = sec > 0 ? km / (sec / 3600) : 0;
  // Calories estimate: GPS distance ho to ~1 kcal/kg/km (running) ya
  // ~0.8 (walking); warna steps se ~0.04 kcal/step. Body weight profile
  // me abhi hai nahi, isliye 70kg assumed — UI me estimate likha aata hai.
  const kcal = km > 0.05 ? km * 70 * (spd >= 6 ? 1.0 : 0.8) : steps * 0.04;
  const cadence = sec > 0 ? Math.round(steps / (sec / 60)) : 0;

  const save = () => {
    if (steps === 0) return;
    addSession({ type: "run", reps: steps, rejected: suspicious, durationSec: sec, distanceKm: +km.toFixed(2), src: "ai" });
    notify("Run saved", `${steps} steps · ${km.toFixed(2)} km · ≈${Math.round(kcal)} kcal`, { kind: "step" });
    setRunning(false);
    clearLive();
    setSteps(0);
    setKm(0);
    setSec(0);
    setSuspicious(0);
    st.current.path = [];
    st.current.t0 = 0;
    setMsg("RUN SAVE HO GAYA");
  };

  return (
    <div>
      <div className="card pixel p-5 relative overflow-hidden">
        <div className="absolute inset-0 grid-bg opacity-40" />
        <div className="relative">
          <div className="flex items-center gap-2 font-mono text-[8px] tracking-widest text-dust">
            <span className={cn("w-2 h-2", running ? "bg-accent blink" : "bg-line")} />
            {running ? (gpsOn ? "TRACKING · GPS LIVE" : "TRACKING · STEPS ONLY") : "READY"}
            {wakeOn && <span className="ml-auto flex items-center gap-1 text-accent"><Sun className="w-3 h-3" /> SCREEN ON</span>}
          </div>

          <div className="mt-4 flex items-end gap-3">
            <div className="text-7xl font-black tabular-nums leading-none text-paper">{steps.toLocaleString()}</div>
            <div className="pb-2 font-mono text-[9px] text-dust">STEPS</div>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { k: "DISTANCE", v: `${km.toFixed(2)} km` },
              { k: "TIME", v: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` },
              { k: "PACE", v: pace ? `${Math.floor(pace)}'${String(Math.round((pace % 1) * 60)).padStart(2, "0")}"` : "—" },
              { k: "SPEED", v: spd ? `${spd.toFixed(1)} km/h` : "—" },
              { k: "CALORIES", v: `≈${Math.round(kcal)} kcal` },
              { k: "CADENCE", v: cadence ? `${cadence}/min` : "—" },
            ].map((x) => (
              <div key={x.k} className="pixel-corners-sm bg-panel2 border-2 border-line p-2.5">
                <div className="font-mono text-[7px] uppercase tracking-widest text-dust">{x.k}</div>
                <div className="font-body text-xl text-paper leading-tight mt-0.5 tabular-nums">{x.v}</div>
              </div>
            ))}
          </div>

          {/* live track */}
          <div className="mt-4">
            <div className="flex items-center gap-2 font-mono text-[7px] tracking-[0.18em] text-dust mb-2">
              <MapPin className="w-3 h-3" /> LIVE TRACK · {st.current.path.length} POINTS
            </div>
            <canvas ref={canvas} className="w-full h-32 pixel-corners-sm bg-panel2 border-2 border-line" />
          </div>

          {suspicious > 0 && (
            <div className="mt-3 font-body text-base text-blood flex items-center gap-1.5">
              <TriangleAlert className="w-4 h-4 shrink-0" /> {suspicious} suspicious events filter kiye (shake / vehicle speed)
            </div>
          )}
          {bgLost && <div className="mt-3 font-body text-base text-blood">WARNING: the sensor was throttled in the background — the count may be incomplete.</div>}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {!running ? (
          <Btn onClick={start}>
            <Play className="w-3.5 h-3.5" /> {sec ? "RESUME" : "START RUN"}
          </Btn>
        ) : (
          <Btn variant="ghost" onClick={pause}>
            <Pause className="w-3.5 h-3.5" /> PAUSE
          </Btn>
        )}
        <Btn variant={running ? "primary" : "ghost"} onClick={save} disabled={steps === 0}>
          <Save className="w-3.5 h-3.5" /> FINISH &amp; SAVE
        </Btn>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <Btn variant="soft" full onClick={toggleWake}>
          <Sun className="w-3 h-3" /> {wakeOn ? "SCREEN ON: ON" : "SCREEN ON: OFF"}
        </Btn>
        <Btn
          variant="soft"
          full
          onClick={() => {
            setSteps(0);
            setKm(0);
            setSec(0);
            setSuspicious(0);
            st.current.path = [];
            st.current.t0 = 0;
            setRunning(false);
            clearLive();
          }}
        >
          <Footprints className="w-3 h-3" /> RESET
        </Btn>
      </div>

      {msg && <div className="mt-2 font-body text-base text-accent text-center">{msg}</div>}

      <div className="mt-4 pixel-corners bg-panel border-2 border-line p-3">
        <div className="flex items-start gap-2 font-body text-base text-dust leading-snug">
          <Smartphone className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <span>
            <b className="text-paper">Screen off / app background:</b> browsers throttle JavaScript in the background, so counting slows down there — that's a browser limitation, not a bug.
            Keeping "SCREEN ON" active prevents the phone from sleeping so the count stays accurate. Full background tracking requires an Android app (Capacitor) — that's a separate task. Calories is an estimate assuming 70 kg body weight (weight setting abhi profile me nahi hai) — GPS distance ho to distance-based, warna steps-based.
          </span>
        </div>
      </div>
    </div>
  );
}
