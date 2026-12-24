import { useCallback, useEffect, useRef, useState } from "react";
import { Footprints, MapPin, Pause, Play, Save, Smartphone, Sun, TriangleAlert } from "lucide-react";
import { Btn } from "../components/ui";
import { useStore } from "../store";
import { cn } from "../utils/cn";
import { buzz } from "../lib/audio";
import { notify } from "../lib/notify";
import { isNativeRunTracker, runNative, type RunStatus } from "../lib/runNative";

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

const NATIVE_SYNC_KEY = "califlex.runNativeSteps";

function loadNativeSynced() {
  try {
    return Number(localStorage.getItem(NATIVE_SYNC_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveNativeSynced(n: number) {
  try {
    if (n > 0) localStorage.setItem(NATIVE_SYNC_KEY, String(n));
    else localStorage.removeItem(NATIVE_SYNC_KEY);
  } catch {
    /* ignore */
  }
}

function parseNativePath(raw: string) {
  const pts: Pt[] = [];
  raw.split(";").forEach((seg) => {
    const [la, lo] = seg.split(",").map(Number);
    if (Number.isFinite(la) && Number.isFinite(lo)) pts.push({ lat: la, lon: lo });
  });
  return pts;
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
  const [nativeHasCounter, setNativeHasCounter] = useState(true);
  const [preciseLoc, setPreciseLoc] = useState(true);
  const native = useRef(isNativeRunTracker()).current;
  const nativeSteps = useRef(loadNativeSynced());
  const nativeWasRunning = useRef(false);
  const nativeStartAt = useRef(0);
  const nativePauseAt = useRef(0);
  const nativeResumeAt = useRef(0);
  const nativePathCount = useRef(-1);

  const canvas = useRef<HTMLCanvasElement>(null);
  const st = useRef({
    lp: 9.8,
    avg: 9.8,
    last: 0,
    above: false,
    lastPos: null as Pt | null,
    lastPosAt: 0,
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
      if (!native) {
        const el = Math.floor((Date.now() - st.current.t0) / 1000);
        setSec(el);
      }
      drawPath();
    }, 500);
    return () => window.clearInterval(id);
  }, [running, drawPath, native]);

  const applyNative = useCallback(
    (s: RunStatus) => {
      const now = Date.now();
      if (!s.running) {
        if (nativeWasRunning.current && now - nativeStartAt.current > 3000) {
          nativeWasRunning.current = false;
          nativeSteps.current = 0;
          saveNativeSynced(0);
          setRunning(false);
        }
        return;
      }
      nativeWasRunning.current = true;
      nativeStartAt.current = 0;
      if (s.paused) {
        nativePauseAt.current = 0;
        if (nativeResumeAt.current && now - nativeResumeAt.current < 2000) return;
        nativeResumeAt.current = 0;
      } else {
        nativeResumeAt.current = 0;
        if (nativePauseAt.current && now - nativePauseAt.current < 2000) return;
        nativePauseAt.current = 0;
      }
      if (s.steps < nativeSteps.current) nativeSteps.current = 0;
      setSteps(s.steps);
      setSec(s.elapsedSec);
      setRunning(!s.paused);
      setNativeHasCounter(s.hasStepCounter);
      setPreciseLoc(s.locationPrecise !== false);
      setKm(s.distanceKm || 0);
      setSuspicious(s.suspicious || 0);
      setGpsOn(s.hasLocation);
      if (s.steps > nativeSteps.current) {
        const add = s.steps - nativeSteps.current;
        nativeSteps.current = s.steps;
        saveNativeSynced(s.steps);
        bump("steps", add);
      }
    },
    [bump],
  );

  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    const sync = async () => {
      try {
        const s = await runNative.getStatus();
        if (cancelled) return;
        applyNative(s);
        if (s.running && s.pathCount !== nativePathCount.current) {
          nativePathCount.current = s.pathCount;
          try {
            const p = await runNative.getPath();
            if (!cancelled) {
              st.current.path = parseNativePath(p.path || "");
              drawPath();
            }
          } catch {
            /* path optional */
          }
        }
      } catch {
        /* plugin unavailable */
      }
    };
    void sync();
    const id = window.setInterval(sync, 700);
    const onVis = () => {
      if (!document.hidden) void sync();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [native, applyNative, drawPath]);

  /* ---- motion + gps ---- */
  useEffect(() => {
    if (!running) return;
    const onMotion = native
      ? null
      : (e: DeviceMotionEvent) => {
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
    if (onMotion) window.addEventListener("devicemotion", onMotion);

    if (!native && "geolocation" in navigator) {
      o_watch();
    }
    function o_watch() {
      st.current.watch = navigator.geolocation.watchPosition(
        (p) => {
          const acc = p.coords.accuracy ?? 999;
          if (!Number.isFinite(acc) || acc > 60) return;
          setGpsOn(true);
          setBgLost(false);
          const o = st.current;
          const cur = { lat: p.coords.latitude, lon: p.coords.longitude };
          const at = p.timestamp || Date.now();
          if (!o.lastPos) {
            o.lastPos = cur;
            o.lastPosAt = at;
            o.path.push(cur);
            return;
          }
          const d = haversine(o.lastPos, cur);
          const rawDt = (at - (o.lastPosAt || at - 1000)) / 1000;
          if (rawDt > 30) {
            o.lastPos = cur;
            o.lastPosAt = at;
            return;
          }
          const dt = Math.max(1, rawDt);
          const spd = typeof p.coords.speed === "number" && Number.isFinite(p.coords.speed) ? p.coords.speed : (d * 1000) / dt;
          const minMoveKm = Math.max(0.003, Math.min(0.015, acc * 0.0006));
          if (d >= minMoveKm) {
            if (spd > 12 || (d * 1000) / dt > 12) {
              setSuspicious((x) => x + 1);
            } else {
              setKm((k) => k + d);
              // path thin karo (har point nahi)
              const path = o.path;
              if (!path.length || haversine(path[path.length - 1], cur) > 0.004) {
                path.push(cur);
                if (path.length > 800) path.splice(0, path.length - 800);
              }
            }
            o.lastPos = cur;
            o.lastPosAt = at;
          }
        },
        () => {
          setGpsOn(false);
          if (!native) setMsg("Location unavailable. Allow location access to track distance; steps will still be counted.");
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
      );
    }
    return () => {
      if (onMotion) window.removeEventListener("devicemotion", onMotion);
      navigator.geolocation?.clearWatch(st.current.watch);
    };
  }, [running, bump, s.settings.haptics, native]);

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
      if (!nav.wakeLock) return setMsg("Keep-screen-awake is not supported in this browser.");
      st.current.wake = await nav.wakeLock.request("screen");
      setWakeOn(true);
      st.current.wake.addEventListener?.("release", () => setWakeOn(false));
    } catch {
      setMsg("Could not keep the screen awake. Battery Saver may be enabled.");
    }
  };

  /* ---- background best-effort: resume par sync ---- */
  useEffect(() => {
    if (native) return;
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
  }, [running, native]);

  useEffect(() => () => void st.current.wake?.release(), []);

  const start = async () => {
    setMsg("");
    if (native) {
      try {
        const fresh = sec === 0;
        if (fresh) {
          try {
            const cur = await runNative.getStatus();
            if (cur.running) {
              applyNative(cur);
              return;
            }
          } catch {
            /* continue with start */
          }
        }
        if (fresh) {
          nativeSteps.current = 0;
          nativePathCount.current = -1;
          saveNativeSynced(0);
          setSteps(0);
          setKm(0);
          setSuspicious(0);
          setGpsOn(false);
          st.current.path = [];
          st.current.lastPos = null;
          st.current.lastPosAt = 0;
        }
        nativeStartAt.current = Date.now();
        nativePauseAt.current = 0;
        nativeResumeAt.current = fresh ? 0 : Date.now();
        await runNative.start(fresh);
        nativeWasRunning.current = true;
        setRunning(true);
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        setMsg(
          m.toLowerCase().includes("permission")
            ? "Some permissions were denied. Location or notifications may be limited, but step counting can still work."
            : `BACKGROUND TRACKING START FAILED: ${m}`,
        );
      }
      return;
    }
    const DM = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DM?.requestPermission === "function") {
      try {
        const r = await DM.requestPermission();
        if (r !== "granted") return setMsg("Motion permission was denied. Allow access to count steps.");
      } catch {
        return setMsg("Allow motion access in your device settings, then try again.");
      }
    }
    if (!("ondevicemotion" in window)) setMsg("No motion sensor was detected. Step counting is unavailable on this device.");
    if (sec === 0) {
      st.current.t0 = Date.now();
      st.current.path = [];
      st.current.lastPos = null;
      st.current.lastPosAt = 0;
    } else st.current.t0 = Date.now() - sec * 1000;
    setRunning(true);
  };

  const pause = () => {
    st.current.lastPos = null;
    st.current.lastPosAt = 0;
    if (native) {
      nativePauseAt.current = Date.now();
      nativeResumeAt.current = 0;
      void runNative.pause().catch(() => {});
    }
    setRunning(false);
  };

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
    notify("Run saved", `${steps} steps · ${km.toFixed(2)} km · ${Math.round(kcal)} kcal`, { kind: "step" });
    if (native) {
      nativeWasRunning.current = false;
      nativeStartAt.current = 0;
      nativePauseAt.current = 0;
      nativeResumeAt.current = 0;
      nativeSteps.current = 0;
      nativePathCount.current = -1;
      saveNativeSynced(0);
      void runNative.stop().catch(() => {});
    }
    setRunning(false);
    setGpsOn(false);
    clearLive();
    setSteps(0);
    setKm(0);
    setSec(0);
    setSuspicious(0);
    setBgLost(false);
    st.current.path = [];
    st.current.lastPos = null;
    st.current.lastPosAt = 0;
    st.current.t0 = 0;
    setMsg("Run saved successfully.");
  };

  return (
    <div>
      <div className="card pixel p-5 relative overflow-hidden">
        <div className="absolute inset-0 grid-bg opacity-40" />
        <div className="relative">
          <div className="flex items-center gap-2 font-mono text-[8px] tracking-widest text-dust">
            <span className={cn("w-2 h-2", running ? "bg-accent blink" : "bg-line")} />
            {running ? (gpsOn ? "TRACKING · GPS LIVE" : "TRACKING · STEPS ONLY") : "READY"}
            {native && (running || sec > 0) && (
              <span className="ml-auto flex items-center gap-1 text-mint">{nativeHasCounter ? "BG STEP COUNTER" : "BG ACCEL FALLBACK"}</span>
            )}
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
              <TriangleAlert className="w-4 h-4 shrink-0" /> {suspicious} suspicious movement events filtered (shaking or vehicle speed).
            </div>
          )}
          {bgLost && <div className="mt-3 font-body text-base text-blood">WARNING: the sensor was throttled in the background — the count may be incomplete.</div>}
          {native && running && !preciseLoc && (
            <div className="mt-3 font-body text-base text-blood">
              Location is approximate. To improve distance accuracy, open Android Settings → Apps → CaliFlex → Permissions → Location and enable Precise location.
            </div>
          )}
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
            if (native) {
              nativeWasRunning.current = false;
              nativeStartAt.current = 0;
              nativePauseAt.current = 0;
              nativeResumeAt.current = 0;
              nativeSteps.current = 0;
              nativePathCount.current = -1;
              saveNativeSynced(0);
              void runNative.stop().catch(() => {});
            }
            setSteps(0);
            setKm(0);
            setSec(0);
            setSuspicious(0);
            setGpsOn(false);
            setBgLost(false);
            st.current.path = [];
            st.current.lastPos = null;
            st.current.lastPosAt = 0;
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
          {native ? (
            <span>
              <b className="text-paper">Background tracking:</b> On Android, a foreground service tracks steps and GPS distance while the app is in the background. It uses the hardware step counter when available, with the accelerometer as a fallback.
              Allow location and notification access for distance tracking and live updates. Steps can still be counted without them. Calorie estimates use an assumed body weight of 70 kg.
            </span>
          ) : (
            <span>
              <b className="text-paper">Background tracking:</b> Browsers may slow step counting when the app is in the background. This is a browser limitation.
              Keep the screen awake to reduce interruptions. The Android app supports full background tracking. Calorie estimates use an assumed body weight of 70 kg and are based on distance when GPS is available, or on steps otherwise.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
