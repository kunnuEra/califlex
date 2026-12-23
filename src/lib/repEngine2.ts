// CaliFlex Rep Engine v2 — research-backed counting pipeline:
//  * joint angle from 3D world landmarks (image-space 2D angle drifts badly
//    off side-view; measured up to ~43° drift in pose-rep-counting studies)
//  * One-Euro filter on landmark coordinates (not on the angle)
//  * both arms/legs averaged when visible, best-side fallback
//  * hysteresis FSM: flex <= downThr, extend >= upThr, 2-frame confirmation
//  * ROM gate + tempo gate; form (body line) is a soft bad-frame ratio,
//    so one noisy frame can no longer kill a whole rep
//  * visibility dropout HOLDS state (last angle kept) instead of freezing
//    the UI or resetting mid-rep; long loss (>~1.5s) returns to idle
// Modes: "angle3d" (default, most reliable), "angle2d" (legacy geometry),
//        "distance" (shoulder-wrist distance normalized by torso length)
import type { EngineState, Kind, LM } from "./repEngine";

export type Engine2Mode = "angle3d" | "angle2d" | "distance";

const IDX = {
  L: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27, ft: 31 },
  R: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28, ft: 32 },
};

const vis = (p?: LM) => p?.visibility ?? 1;
const V = (p: LM, useZ: boolean) => ({ x: p.x, y: p.y, z: useZ ? (p.z ?? 0) : 0 });
const sub = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});
const len3 = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z) || 1e-6;
const dist3 = (a: LM, b: LM, useZ: boolean) => len3(sub(V(a, useZ), V(b, useZ)));

export function angle3D(a: LM, b: LM, c: LM, useZ = true) {
  const A = V(a, useZ);
  const B = V(b, useZ);
  const C = V(c, useZ);
  const ab = sub(A, B);
  const cb = sub(C, B);
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z;
  return (Math.acos(Math.max(-1, Math.min(1, dot / (len3(ab) * len3(cb))))) * 180) / Math.PI;
}

/** Torso tilt away from horizontal (0 = flat plank), 3D. */
function tiltFromHorizontal(sh: LM, hip: LM, useZ: boolean) {
  const v = sub(V(hip, useZ), V(sh, useZ));
  return (Math.atan2(Math.abs(v.y), Math.hypot(v.x, v.z)) * 180) / Math.PI;
}

/** Torso tilt away from vertical (0 = standing tall), 3D. */
function tiltFromVertical(sh: LM, hip: LM, useZ: boolean) {
  const v = sub(V(sh, useZ), V(hip, useZ));
  return (Math.atan2(Math.hypot(v.x, v.z), Math.abs(v.y)) * 180) / Math.PI;
}

// ---------- One-Euro filter (Casiez, Roussel & Vogel, CHI 2012) ----------
class OneEuro1D {
  private xPrev = 0;
  private dxPrev = 0;
  private tPrev = 0;
  private init = false;

  constructor(
    // 2.5 Hz tuned on synthetic athlete: 1.4 Hz attenuated fast (2 Hz) reps
    // below the flex threshold and delayed lockout past the rep boundary
    private minCutoff = 2.5,
    private beta = 0.8,
    private dCutoff = 1.0,
  ) {}

  reset() {
    this.init = false;
  }

  private alpha(fc: number, dt: number) {
    const tau = 1 / (2 * Math.PI * fc);
    return 1 / (1 + tau / dt);
  }

  filter(x: number, t: number) {
    if (!this.init) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = t;
      this.init = true;
      return x;
    }
    let dt = (t - this.tPrev) / 1000;
    this.tPrev = t;
    if (!(dt > 0) || dt > 0.5) {
      // long gap / clock jump: reseed instead of trusting stale velocity
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }
    if (dt < 0.001) dt = 0.001;
    const dx = (x - this.xPrev) / dt;
    const aD = this.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const fc = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = this.alpha(fc, dt);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.dxPrev = dxHat;
    this.xPrev = xHat;
    return xHat;
  }
}

class LandmarkSmoother {
  private filters = new Map<number, { x: OneEuro1D; y: OneEuro1D; z: OneEuro1D }>();
  private last: LM[] | null = null;

  reset() {
    this.filters.clear();
    this.last = null;
  }

  smooth(lm: LM[], t: number): LM[] {
    const out = lm.map((p, i) => {
      const prev = this.last?.[i];
      // occluded landmark: hold last smoothed position, do not feed garbage in
      if (prev && p.visibility != null && p.visibility < 0.2) return { ...prev };
      let f = this.filters.get(i);
      if (!f) {
        f = { x: new OneEuro1D(), y: new OneEuro1D(), z: new OneEuro1D() };
        this.filters.set(i, f);
      }
      return {
        x: f.x.filter(p.x, t),
        y: f.y.filter(p.y, t),
        z: f.z.filter(p.z ?? 0, t),
        visibility: p.visibility,
      };
    });
    this.last = out.map((p) => ({ ...p }));
    return out;
  }
}

// ---------- thresholds (research consensus: IO Motion / Condados / Venuu) ----------
const THR = {
  pushup: {
    // ext=145 on the *smoothed* signal (literature uses 150-160 raw): landmark
    // filtering brings a full-lockout peak down by ~5-8°, measured on the
    // synthetic athlete (raw peak 157° -> smoothed ~150°). The 95->145
    // hysteresis gap stays far wider than landmark jitter.
    angle: { flex: 95, ext: 145, minRom: 40, minExc: 25 },
    distance: { flex: 0.62, ext: 0.85, minRom: 0.25, minExc: 0.12 },
  },
  squat: {
    // flex=105 (smoothing parallel squat ko ~100-105 tak la deti hai;
    // 100 wala threshold aksar borderline miss karta tha)
    angle: { flex: 105, ext: 160, minRom: 40, minExc: 25 },
    distance: { flex: 0.62, ext: 0.85, minRom: 0.25, minExc: 0.12 },
  },
} as const;

interface Chain {
  sig: number;
  angle: number;
  body: number | null;
  tilt: number | null;
  segLen: number;
  refY: number;
  ok: boolean;
}

export class RepEngine2 {
  kind: Kind;
  mode: Engine2Mode;
  st: EngineState;
  private smoother = new LandmarkSmoother();
  private repStart = 0;
  private flexedAt = 0;
  private minSig = Infinity;
  private maxSig = -Infinity;
  private formBad = 0;
  private formFrames = 0;
  private flexConfirm = 0;
  private extConfirm = 0;
  private midConfirm = 0;
  private missing = 0;
  private tiltBad = 0;
  private refLen = 0.2;
  private refMinY = Infinity;
  private refMaxY = -Infinity;

  constructor(kind: Kind, opts?: { mode?: Engine2Mode }) {
    this.kind = kind;
    this.mode = opts?.mode ?? "angle3d";
    this.st = RepEngine2.blank();
  }

  static blank(): EngineState {
    return {
      count: 0,
      rejected: 0,
      phase: "idle",
      angle: 0,
      bodyLine: 0,
      formOk: false,
      inPosition: false,
      feedback: "Get into frame — full body visible",
      lastEvent: null,
      lastEventAt: 0,
    };
  }

  reset(kind?: Kind) {
    if (kind) this.kind = kind;
    this.st = RepEngine2.blank();
    this.smoother.reset();
    this.repStart = 0;
    this.flexedAt = 0;
    this.minSig = Infinity;
    this.maxSig = -Infinity;
    this.formBad = 0;
    this.formFrames = 0;
    this.flexConfirm = 0;
    this.extConfirm = 0;
    this.missing = 0;
    this.tiltBad = 0;
    this.midConfirm = 0;
    this.refMinY = Infinity;
    this.refMaxY = -Infinity;
  }

  setMode(mode: Engine2Mode) {
    this.mode = mode;
    this.reset(this.kind);
  }

  private reject(reason: string, t: number) {
    this.st.rejected++;
    this.st.feedback = `Rep rejected — ${reason}`;
    this.st.lastEvent = "reject";
    this.st.lastEventAt = t;
  }

  private accept(t: number) {
    this.st.count++;
    this.st.feedback = "Clean rep";
    this.st.lastEvent = "rep";
    this.st.lastEventAt = t;
  }

  update(lmRaw: LM[] | null, t: number): EngineState {
    const st = this.st;
    if (!lmRaw || lmRaw.length < 29) {
      this.missing++;
      st.inPosition = false;
      st.formOk = false;
      if (this.missing > 30) {
        st.phase = "idle";
        this.repStart = 0;
      }
      st.feedback = "No body detected — step back so your full body is visible";
      return { ...st };
    }

    const lm = this.smoother.smooth(lmRaw, t);
    const useZ = this.mode !== "angle2d";
    const sigKind: "angle" | "distance" = this.mode === "distance" && this.kind === "pushup" ? "distance" : "angle";
    const thr = THR[this.kind][sigKind];
    const isPush = this.kind === "pushup";

    const chain = (s: typeof IDX.L): Chain => {
      const sh = lm[s.sh];
      const el = lm[s.el];
      const wr = lm[s.wr];
      const hip = lm[s.hip];
      const kn = lm[s.kn];
      const an = lm[s.an];
      const ft = lm[s.ft];
      // squat me ankle frame se bahar ho jaye to foot-index fallback
      // (phone placement par feet crop hona aam hai — wahi wajah thi ki
      // squat chain aksar dropout ho jata tha aur rep count nahi hota tha)
      const sqAnkle = vis(an) >= vis(ft) ? an : ft;
      const foot = vis(an) > 0.3 ? an : kn;
      if (isPush) {
        const ok = Math.min(vis(sh), vis(el), vis(wr)) >= 0.35;
        const ang = angle3D(sh, el, wr, useZ);
        const sig =
          sigKind === "distance"
            ? dist3(sh, wr, useZ) / Math.max(dist3(sh, hip, useZ), 1e-6)
            : ang;
        const body = vis(hip) >= 0.3 && vis(foot) >= 0.3 ? angle3D(sh, hip, foot, useZ) : null;
        const tilt = vis(hip) >= 0.3 ? tiltFromHorizontal(sh, hip, useZ) : null;
        return { sig, angle: ang, body, tilt, segLen: dist3(sh, el, useZ) + dist3(el, wr, useZ), refY: sh.y, ok };
      }
      const ok = Math.min(vis(hip), vis(kn), vis(sqAnkle)) >= 0.35;
      const ang = angle3D(hip, kn, sqAnkle, useZ);
      const body = vis(sh) >= 0.3 ? angle3D(sh, hip, kn, useZ) : null;
      const tilt = vis(sh) >= 0.3 ? tiltFromVertical(sh, hip, useZ) : null;
      return {
        sig: ang,
        angle: ang,
        body,
        tilt,
        segLen: dist3(hip, kn, useZ),
        refY: hip.y,
        ok,
      };
    };

    const cand = [chain(IDX.L), chain(IDX.R)].filter((c) => c.ok);
    if (!cand.length) {
      // dropout: HOLD phase and last angle; only long loss returns to idle
      this.missing++;
      st.inPosition = false;
      st.feedback =
        this.missing <= 30
          ? "Tracking lost — hold position…"
          : "No body detected — step back so your full body is visible";
      if (this.missing > 30) {
        st.phase = "idle";
        this.repStart = 0;
        this.flexConfirm = 0;
        this.extConfirm = 0;
        this.midConfirm = 0;
      }
      return { ...st };
    }
    this.missing = 0;

    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const sig = avg(cand.map((c) => c.sig));
    const displayAngle = avg(cand.map((c) => c.angle));
    const segLen = avg(cand.map((c) => c.segLen));
    const refY = avg(cand.map((c) => c.refY));
    const bodies = cand.map((c) => c.body).filter((v): v is number => v != null);
    const tilts = cand.map((c) => c.tilt).filter((v): v is number => v != null);
    const body = bodies.length ? avg(bodies) : null;
    const tilt = tilts.length ? avg(tilts) : null;

    st.angle = Math.round(displayAngle);
    if (body != null) st.bodyLine = Math.round(body);

    // per-frame form: null = not measurable this frame (never latches a rep bad)
    // squat me bottom par torso 35-55deg aage jhukna normal hai —
    // pehle 50deg wali seema acche reps ko bhi "bad form" gin leti thi
    const formOkFrame: boolean | null =
      body == null ? null : isPush ? body >= 148 : tilt != null && tilt < 65;
    if (formOkFrame != null) st.formOk = formOkFrame;

    const inPos = tilt != null && tilt < 55;
    st.inPosition = inPos;

    // sustained bad tilt exits the set; single noisy frames do not
    const tiltExitBad = tilt != null && (isPush ? tilt >= 65 : tilt >= 80);
    this.tiltBad = tiltExitBad ? this.tiltBad + 1 : 0;
    const tiltExitFrames = isPush ? 10 : 15;
    if (this.tiltBad > tiltExitFrames && st.phase !== "down") {
      st.phase = "idle";
      this.repStart = 0;
      this.flexConfirm = 0;
      this.extConfirm = 0;
    }

    const trackRep = () => {
      if (sig < this.minSig) this.minSig = sig;
      if (refY < this.refMinY) this.refMinY = refY;
      if (refY > this.refMaxY) this.refMaxY = refY;
      if (formOkFrame != null) {
        this.formFrames++;
        if (!formOkFrame) this.formBad++;
      }
    };

    if (st.phase === "idle") {
      this.repStart = 0;
      this.flexConfirm = 0;
      this.extConfirm = 0;
      this.midConfirm = 0;
      if (inPos && sig >= thr.ext) {
        st.phase = "up";
        this.maxSig = sig;
        this.minSig = sig;
        this.refLen = segLen || 0.2;
        this.refMinY = refY;
        this.refMaxY = refY;
        st.feedback = isPush ? "Locked in — go down" : "Ready — squat down";
      } else {
        st.feedback = !inPos
          ? isPush
            ? "Get into plank position (body horizontal)"
            : "Stand tall, full body in frame"
          : isPush
            ? "Extend arms fully to start"
            : "Stand up straight to start";
      }
      return { ...st };
    }

    if (st.phase === "up") {
      if (sig > this.maxSig) this.maxSig = sig;
      const descendAt = thr.ext - (sigKind === "distance" ? 0.08 : 15);
      if (this.repStart === 0 && sig < descendAt) {
        this.repStart = t;
        this.minSig = sig;
        this.formBad = 0;
        this.formFrames = 0;
        this.refMinY = refY;
        this.refMaxY = refY;
      }
      if (this.repStart) trackRep();

      this.flexConfirm = sig <= thr.flex ? this.flexConfirm + 1 : 0;
      if (this.flexConfirm >= 2) {
        st.phase = "down";
        this.flexedAt = t;
        st.feedback = "Good depth — push up";
        return { ...st };
      }

      if (this.repStart && sig >= thr.ext) {
        // returned to the top without reaching depth: shallow rep
        if (this.maxSig - this.minSig >= thr.minExc) this.reject("not deep enough (half rep)", t);
        this.repStart = 0;
        this.minSig = sig;
        this.formBad = 0;
        this.formFrames = 0;
        this.refMinY = refY;
        this.refMaxY = refY;
        this.flexConfirm = 0;
        return { ...st };
      }

      st.feedback = !this.repStart
        ? st.formOk
          ? "Locked in — go down"
          : "Straighten your body line"
        : formOkFrame === false
          ? isPush
            ? "Hips sagging / piking!"
            : "Keep chest up"
          : isPush
            ? "Lower… chest to floor"
            : "Lower… hips back, chest up";
      return { ...st };
    }

    // phase "down" (flexed): wait for extension, then judge the rep.
    // Lenient lockout band: a rep that flexes deep and climbs back into
    // (ext - 20deg) is judged immediately — an imperfect final lockout no
    // longer stalls the FSM forever (measured: fast/bouncing reps smooth
    // to a ~137deg peak and never reach the full 145deg ext gate). Bounces
    // still fail the tempo gate below; slow incomplete reps still count.
    trackRep();
    const midBand = thr.ext - (sigKind === "distance" ? 0.1 : 20);
    this.extConfirm = sig >= thr.ext ? this.extConfirm + 1 : 0;
    this.midConfirm = sig >= midBand ? this.midConfirm + 1 : 0;
    if (this.extConfirm >= 2 || this.midConfirm >= 2) {
      const dur = t - (this.repStart || this.flexedAt);
      const rom = this.maxSig - this.minSig;
      const drop = (this.refMaxY - this.refMinY) / (this.refLen || 0.2);
      const badRatio = this.formFrames ? this.formBad / this.formFrames : 0;
      if (dur < 550) this.reject("too fast / bouncing", t);
      else if (dur > 8000) this.reject("paused too long", t);
      else if (rom < thr.minRom) this.reject("shallow rep", t);
      else if (drop < 0.08) this.reject("body didn't move (arm-only)", t);
      else if (badRatio > 0.4)
        this.reject(isPush ? "body line broke (hips)" : "chest collapsed", t);
      else this.accept(t);

      st.phase = "up";
      this.repStart = 0;
      this.maxSig = sig;
      this.minSig = sig;
      this.extConfirm = 0;
      this.midConfirm = 0;
      this.flexConfirm = 0;
      this.formBad = 0;
      this.formFrames = 0;
      this.refMinY = refY;
      this.refMaxY = refY;
      this.refLen = segLen || this.refLen;
      return { ...st };
    }

    st.feedback =
      formOkFrame === false
        ? isPush
          ? "Hips sagging / piking!"
          : "Keep chest up"
        : isPush
          ? "Push up — lock out at top"
          : "Drive up — stand tall";
    return { ...st };
  }
}
