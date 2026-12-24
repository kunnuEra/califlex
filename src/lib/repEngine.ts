// CaliFlex Rep Engine — anti-cheat rep counting on top of MediaPipe Pose (33 landmarks)
// Pure logic, no DOM. Feed it landmarks every frame.

export interface LM {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export type Phase = "idle" | "up" | "down";

export interface EngineState {
  count: number;
  rejected: number;
  phase: Phase;
  angle: number; // smoothed primary joint angle
  bodyLine: number; // shoulder-hip-ankle angle (push-up) / torso angle (squat)
  formOk: boolean;
  inPosition: boolean;
  feedback: string;
  lastEvent: "rep" | "reject" | null;
  lastEventAt: number;
}

export type Kind = "pushup" | "squat";

const IDX = {
  L: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27 },
  R: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28 },
};

export function angle(a: LM, b: LM, c: LM) {
  const ab = { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) };
  const cb = { x: c.x - b.x, y: c.y - b.y, z: (c.z ?? 0) - (b.z ?? 0) };
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z;
  const m = Math.hypot(ab.x, ab.y, ab.z) * Math.hypot(cb.x, cb.y, cb.z) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, dot / m))) * 180) / Math.PI;
}
const dist = (a: LM, b: LM) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const vis = (p?: LM) => p?.visibility ?? 1;

export const CONFIG = {
  pushup: { up: 140, down: 95, minBody: 150, maxTorsoTilt: 50, minDrop: 0.12, minRepMs: 180, maxRepMs: 8000 },
  squat: { up: 150, down: 100, minDrop: 0.25, minRepMs: 200, maxRepMs: 8000 },
  minVis: 0.5,
  ema: 0.65,
};

export class RepEngine {
  kind: Kind;
  st: EngineState;
  private repStart = 0;
  private topY = 0;
  private extremeY = 0;
  private formBrokeInRep = false;
  private refLen = 0.2;
  private smoothed = -1;
  private rising = false;

  constructor(kind: Kind) {
    this.kind = kind;
    this.st = RepEngine.blank();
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
    this.st = RepEngine.blank();
    this.smoothed = -1;
  }

  private pickSide(lm: LM[]) {
    const score = (s: typeof IDX.L) => vis(lm[s.sh]) + vis(lm[s.el]) + vis(lm[s.wr]) + vis(lm[s.hip]) + vis(lm[s.kn]) + vis(lm[s.an]);
    return score(IDX.L) >= score(IDX.R) ? IDX.L : IDX.R;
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

  update(lm: LM[] | null, t: number): EngineState {
    const st = this.st;
    if (!lm || lm.length < 29) {
      st.inPosition = false;
      st.formOk = false;
      st.feedback = "No body detected — step back so your full body is visible";
      return { ...st };
    }
    const s = this.pickSide(lm);
    const sh = lm[s.sh], el = lm[s.el], wr = lm[s.wr], hip = lm[s.hip], kn = lm[s.kn], an = lm[s.an];
    const keys = this.kind === "pushup" ? [sh, el, wr, hip, an.visibility! > 0.3 ? an : kn] : [sh, hip, kn, an];
    if (keys.some((p) => vis(p) < CONFIG.minVis)) {
      st.inPosition = false;
      st.formOk = false;
      st.feedback = "Key joints hidden — adjust the camera angle";
      return { ...st };
    }

    if (this.kind === "pushup") return this.pushup(sh, el, wr, hip, vis(an) > 0.3 ? an : kn, t);
    return this.squat(sh, hip, kn, an, t);
  }

  private smooth(raw: number) {
    this.smoothed = this.smoothed < 0 ? raw : this.smoothed + CONFIG.ema * (raw - this.smoothed);
    return this.smoothed;
  }

  private pushup(sh: LM, el: LM, wr: LM, hip: LM, foot: LM, t: number): EngineState {
    const c = CONFIG.pushup;
    const st = this.st;
    const a = this.smooth(angle(sh, el, wr));
    const body = angle(sh, hip, foot);
    // torso tilt from horizontal (0 = flat plank, 90 = standing)
    const tilt = (Math.atan2(Math.abs(hip.y - sh.y), Math.hypot(hip.x - sh.x, (hip.z ?? 0) - (sh.z ?? 0))) * 180) / Math.PI;
    const torsoTilt = Math.min(tilt, 180 - tilt);
    st.angle = a;
    st.bodyLine = body;
    st.inPosition = torsoTilt < c.maxTorsoTilt && wr.y > sh.y - 0.02;
    st.formOk = body >= c.minBody;

    if (!st.inPosition) {
      st.phase = "idle";
      st.feedback = torsoTilt >= c.maxTorsoTilt ? "Get into plank position (body horizontal)" : "Hands on the floor under shoulders";
      return { ...st };
    }

    if (st.phase === "idle") {
      if (a > c.up) {
        st.phase = "up";
        this.topY = sh.y;
        this.refLen = dist(sh, el) + dist(el, wr);
        st.feedback = st.formOk ? "Locked in — go down" : "Straighten your body line";
      } else st.feedback = "Extend arms fully to start";
      return { ...st };
    }

    if (st.phase === "up") {
      this.topY = Math.min(this.topY * 0.9 + sh.y * 0.1, sh.y); // track highest shoulder
      if (a < c.up - 10 && this.repStart === 0) {
        this.repStart = t;
        this.extremeY = sh.y;
        this.formBrokeInRep = false;
      }
      if (this.repStart) {
        this.extremeY = Math.max(this.extremeY, sh.y);
        if (!st.formOk) this.formBrokeInRep = true;
        if (a < c.down) {
          st.phase = "down";
          st.feedback = "Good depth — push up";
        } else if (a > c.up) {
          // came back up without reaching depth
          if (this.extremeY - this.topY > 0.015) this.reject("not deep enough (half rep)", t);
          this.repStart = 0;
        } else if (!st.lastEvent || t - st.lastEventAt > 900) st.feedback = st.formOk ? "Lower… chest to floor" : "Hips sagging / piking!";
      }
      return { ...st };
    }

    // phase down
    this.extremeY = Math.max(this.extremeY, sh.y);
    if (!st.formOk) this.formBrokeInRep = true;
    if (a > c.down + 30) this.rising = true;
    if (this.rising && a < c.down) {
      // went back down without locking out at the top
      this.reject("no lockout at top", t);
      this.rising = false;
      this.repStart = t;
      this.formBrokeInRep = false;
    }
    if (a > c.up) {
      this.rising = false;
      const dur = t - this.repStart;
      const drop = (this.extremeY - this.topY) / (this.refLen || 0.2);
      if (dur < c.minRepMs) this.reject("too fast / bouncing", t);
      else if (dur > c.maxRepMs) this.reject("paused too long", t);
      else if (drop < c.minDrop) this.reject("body didn't move (arm-only)", t);
      else if (this.formBrokeInRep) this.reject("body line broke (hips)", t);
      else this.accept(t);
      st.phase = "up";
      this.repStart = 0;
      this.topY = sh.y;
    }
    return { ...st };
  }

  private squat(sh: LM, hip: LM, kn: LM, an: LM, t: number): EngineState {
    const c = CONFIG.squat;
    const st = this.st;
    const a = this.smooth(angle(hip, kn, an));
    const torso = angle(sh, hip, kn);
    st.angle = a;
    st.bodyLine = torso;
    const standingTall = sh.y < hip.y && hip.y < kn.y + 0.05;
    st.inPosition = standingTall || st.phase === "down";
    st.formOk = sh.y < hip.y - 0.05; // chest not collapsed below hips

    if (!st.inPosition) {
      st.phase = "idle";
      st.feedback = "Stand tall, full body in frame";
      return { ...st };
    }
    if (st.phase === "idle") {
      if (a > c.up) {
        st.phase = "up";
        this.topY = hip.y;
        this.refLen = dist(hip, kn);
        st.feedback = "Ready — squat down";
      } else st.feedback = "Stand up straight to start";
      return { ...st };
    }
    if (st.phase === "up") {
      if (a < c.up - 10 && this.repStart === 0) {
        this.repStart = t;
        this.extremeY = hip.y;
        this.formBrokeInRep = false;
      }
      if (this.repStart) {
        this.extremeY = Math.max(this.extremeY, hip.y);
        if (!st.formOk) this.formBrokeInRep = true;
        if (a < c.down) {
          st.phase = "down";
          st.feedback = "Depth reached — drive up";
        } else if (a > c.up) {
          if (this.extremeY - this.topY > 0.03) this.reject("not deep enough", t);
          this.repStart = 0;
        } else if (!st.lastEvent || t - st.lastEventAt > 900) st.feedback = "Lower… thighs parallel";
      }
      return { ...st };
    }
    this.extremeY = Math.max(this.extremeY, hip.y);
    if (!st.formOk) this.formBrokeInRep = true;
    if (a > c.up) {
      const dur = t - this.repStart;
      const drop = (this.extremeY - this.topY) / (this.refLen || 0.2);
      if (dur < c.minRepMs) this.reject("too fast", t);
      else if (drop < c.minDrop) this.reject("hips didn't drop", t);
      else if (this.formBrokeInRep) this.reject("chest collapsed", t);
      else this.accept(t);
      st.phase = "up";
      this.repStart = 0;
      this.topY = hip.y;
    }
    return { ...st };
  }
}

// ---------- Synthetic athlete for self-test (no camera needed) ----------
// Produces realistic side-view push-up landmarks. mode "clean" = full reps,
// "half" = half reps (should be rejected), "fast" = bouncing reps, "sag" = hips sagging.
export function syntheticPushup(tMs: number, mode: "clean" | "half" | "fast" | "sag"): LM[] {
  const period = mode === "fast" ? 500 : 1600;
  const phase = (Math.sin((tMs / period) * Math.PI * 2 - Math.PI / 2) + 1) / 2; // 0 top → 1 bottom
  const depth = mode === "half" ? 0.3 : 1;
  const L1 = 0.13, L2 = 0.13;
  const wr = { x: 0.33, y: 0.8 };
  const topD = 0.255, botD = 0.1;
  const d = topD - (topD - botD) * phase * depth;
  const sh = { x: 0.34, y: wr.y - d };
  const an = { x: 0.86, y: 0.8 };
  const sag = mode === "sag" ? 0.07 * (0.5 + phase) : 0;
  const hip = { x: sh.x + (an.x - sh.x) * 0.5, y: sh.y + (an.y - sh.y) * 0.5 + sag };
  const kn = { x: sh.x + (an.x - sh.x) * 0.75, y: sh.y + (an.y - sh.y) * 0.75 + sag * 0.5 };
  // elbow via two-link IK, bending backward (toward feet)
  const mid = { x: (sh.x + wr.x) / 2, y: (sh.y + wr.y) / 2 };
  const dd = Math.hypot(sh.x - wr.x, sh.y - wr.y);
  const h = Math.sqrt(Math.max(0, L1 * L1 - (dd / 2) ** 2));
  const ux = (wr.x - sh.x) / dd, uy = (wr.y - sh.y) / dd;
  const el = { x: mid.x - uy * h * -1, y: mid.y + ux * h * -1 };
  if (el.x < sh.x) { el.x = mid.x + uy * h; el.y = mid.y - ux * h; }
  void L2;
  const head = { x: sh.x - 0.07, y: sh.y - 0.02 };
  const lm: LM[] = Array.from({ length: 33 }, () => ({ x: head.x, y: head.y, visibility: 0.9 }));
  const put = (i: number, p: { x: number; y: number }, v = 0.98) => (lm[i] = { ...p, visibility: v });
  [11, 12].forEach((i) => put(i, sh, i === 11 ? 0.98 : 0.6));
  [13, 14].forEach((i) => put(i, el, i === 13 ? 0.98 : 0.6));
  [15, 16].forEach((i) => put(i, wr, i === 15 ? 0.98 : 0.6));
  [23, 24].forEach((i) => put(i, hip, i === 23 ? 0.98 : 0.6));
  [25, 26].forEach((i) => put(i, kn, i === 25 ? 0.98 : 0.6));
  [27, 28].forEach((i) => put(i, an, i === 27 ? 0.98 : 0.6));
  [29, 31].forEach((i) => put(i, { x: an.x + 0.02, y: an.y + 0.01 }));
  return lm;
}

export const SKELETON: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [0, 11], [0, 12],
];
