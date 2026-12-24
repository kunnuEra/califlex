import { useState } from "react";
import { Dumbbell, Flame, Footprints, HelpCircle, ShieldCheck, Squircle } from "lucide-react";
import Counter from "./Counter";
import RunTracker from "./RunTracker";
import { Btn, Label, Seg, Sheet, ago } from "../components/ui";
import { streak, todayStats, totals, useStore, xpOf, XP_RULES, TIERS, tierFor } from "../store";
import { cn } from "../utils/cn";

type Mode = "pushup" | "squat" | "run";

export default function Train() {
  const { s } = useStore();
  const [mode, setMode] = useState<Mode>("pushup");
  const [xpHelp, setXpHelp] = useState(false);
  const t = todayStats(s); // live counter ke saath → turant update
  const all = totals(s);
  const str = streak(s);
  const xp = xpOf(s);
  const tier = tierFor(xp);

  return (
    <div className="px-4 pb-32 pt-2">
      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-dust">
            TRAIN · {new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).toUpperCase()}
          </div>
          <h1 className="font-mono text-[15px] leading-[1.6] tracking-tight mt-2">
            EVERY REP, <span className="text-accent">VERIFIED.</span>
          </h1>
        </div>
        <div className="flex items-center gap-1.5 pixel-corners-sm border-2 border-line bg-panel px-2.5 py-2 shrink-0">
          <Flame className="w-3.5 h-3.5 text-accent" />
          <span className="font-mono text-[11px] text-paper tabular-nums">{str}</span>
        </div>
      </div>

      {/* LIVE TILES — aaj ka count, chalte hue set ka reps bhi isi me jud jaata hai */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { k: "PUSH-UPS", v: t.pushup, live: !!s.live?.pushup },
          { k: "SQUATS", v: t.squat, live: !!s.live?.squat },
          { k: "STEPS", v: t.steps, live: !!s.live?.steps },
        ].map((x) => (
          <div key={x.k} className={cn("card pixel-corners-sm p-3 relative", x.live && "border-accent")}>
            {x.live && <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-accent blink" />}
            <div className="font-mono text-[7px] uppercase tracking-widest text-dust">{x.k} TODAY</div>
            <div className="font-body text-3xl text-paper leading-none mt-1 tabular-nums">{x.v.toLocaleString()}</div>
          </div>
        ))}
      </div>

      {s.live && (s.live.pushup || s.live.squat || s.live.steps) && (
        <div className="mb-4 pixel-corners-sm bg-panel2 border-2 border-accent px-3 py-2 flex items-center gap-2">
          <span className="w-2 h-2 bg-accent blink shrink-0" />
          <span className="font-mono text-[8px] tracking-wider text-accent">LIVE SET IN PROGRESS</span>
          <span className="font-body text-base text-paper ml-auto tabular-nums">
            {s.live.pushup} PU · {s.live.squat} SQ · {s.live.steps} ST
          </span>
        </div>
      )}

      <Seg<Mode>
        value={mode}
        onChange={setMode}
        options={[
          { id: "pushup", label: "PUSH-UPS" },
          { id: "squat", label: "SQUATS" },
          { id: "run", label: "RUN / STEPS" },
        ]}
      />

      <div className="mt-3">{mode === "run" ? <RunTracker /> : <Counter kind={mode} />}</div>

      <div className="mt-4 pixel-corners bg-panel border-2 border-line p-3 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
        <span className="font-body text-base text-dust leading-snug">
          A rep counts only when: elbow &lt; 95° at the bottom, full lockout &gt; 150° at the top, body line ≥ 150°, real movement, and rep time 0.55–8s. Rejected reps are logged.
        </span>
      </div>

      {/* XP strip */}
      <Label right={<Btn variant="ghost" className="!px-2 !py-1.5 !text-[8px]" onClick={() => setXpHelp(true)}><HelpCircle className="w-3 h-3" /> WHAT IS XP</Btn>}>
        YOUR LEVEL
      </Label>
      <div className="card pixel p-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <span className="font-mono text-[11px]" style={{ color: tier.color }}>
            {tier.name.toUpperCase()}
          </span>
          <span className="font-body text-lg text-paper tabular-nums">{xp.toLocaleString()} XP</span>
        </div>
        <div className="h-3 bg-panel2 border-2 border-line overflow-hidden">
          <div className="h-full bg-accent transition-all duration-500" style={{ width: `${Math.min(100, tier.pct * 100)}%` }} />
        </div>
        <div className="font-body text-base text-dust mt-2">
          {tier.next ? `${(tier.next.min - xp).toLocaleString()} XP to ${tier.next.name}` : "MAX LEVEL — legend"}
        </div>
        <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t-2 border-line">
          {TIERS.map((x) => {
            const Icon = x.icon;
            const on = xp >= x.min;
            return (
              <div key={x.name} className="text-center">
                <Icon className="w-4 h-4 mx-auto mb-1" style={{ color: on ? x.color : "var(--line2)" }} strokeWidth={2.4} />
                <div className={cn("font-mono text-[6.5px] tracking-wider", on ? "text-paper" : "text-dust")}>{x.name.toUpperCase()}</div>
              </div>
            );
          })}
        </div>
      </div>

      <Label>RECENT SESSIONS</Label>
      <div className="card pixel divide-y-2 divide-line">
        {s.sessions.slice(0, 8).map((x) => (
          <div key={x.id} className="cv-auto flex items-center gap-3 px-3.5 py-3">
            <div className="w-9 h-9 grid place-items-center bg-panel2 text-accent border-2 border-line shrink-0">
              {x.type === "pushup" ? <Dumbbell className="w-4 h-4" /> : x.type === "squat" ? <Squircle className="w-4 h-4" /> : <Footprints className="w-4 h-4" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-body text-lg text-paper leading-tight truncate">
                {x.type === "run" ? `RUN · ${(x.distanceKm ?? 0).toFixed(2)} KM` : x.type === "pushup" ? "PUSH-UPS" : "SQUATS"}
              </div>
              <div className="font-mono text-[7.5px] text-dust mt-0.5">
                {Math.floor(x.durationSec / 60)}M {x.durationSec % 60}S · {x.rejected} REJECT · {ago(x.at)} AGO
              </div>
            </div>
            <div className="font-body text-2xl text-paper tabular-nums shrink-0">{x.reps.toLocaleString()}</div>
          </div>
        ))}
        {s.sessions.length === 0 && <div className="p-4 font-body text-lg text-dust">No sessions yet — start your first set.</div>}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          ["LIFETIME PU", all.pushup],
          ["LIFETIME SQ", all.squat],
          ["LIFETIME ST", all.steps],
        ].map(([k, v]) => (
          <div key={k as string} className="card pixel-corners-sm p-2.5 text-center">
            <div className="font-body text-xl text-paper tabular-nums leading-none">{(v as number).toLocaleString()}</div>
            <div className="font-mono text-[6.5px] tracking-widest text-dust mt-1">{k}</div>
          </div>
        ))}
      </div>

      {/* XP explainer */}
      <Sheet open={xpHelp} onClose={() => setXpHelp(false)} title="WHAT IS XP?" wide>
        <p className="font-body text-lg text-dust leading-snug mb-4">
          XP is your <b className="text-paper">total workout score</b> — it shows how active you are and determines your rank (Bronze → Diamond).
        </p>
        <div className="space-y-2">
          {[
            ["1 PUSH-UP", `${XP_RULES.pushup} XP`, "form-verified rep"],
            ["1 SQUAT", `${XP_RULES.squat} XP`, "form-verified rep"],
            ["50 STEPS", "1 XP", "Everyday movement"],
            ["CHALLENGE JOIN", `${XP_RULES.join} XP`, "One-time bonus"],
            ["1V1 DUEL WIN", `${XP_RULES.duelWin} XP`, "Awarded for a win"],
            ["REJECTED REP", "0 XP", "Rejected by form checks"],
          ].map(([k, v, d]) => (
            <div key={k} className="flex items-center gap-3 pixel-corners-sm bg-panel2 border-2 border-line px-3 py-2.5">
              <span className="font-mono text-[8.5px] text-paper w-28 shrink-0">{k}</span>
              <span className="font-mono text-[10px] text-accent w-14 shrink-0">{v}</span>
              <span className="font-body text-base text-dust flex-1 leading-tight">{d}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 font-body text-base text-dust leading-snug">
          <b className="text-paper">Why?</b> Reps take effort and good form, so they earn more XP. Steps happen every day, so they're worth less. Rejected reps score zero so XP can't be farmed by cheating.
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          {TIERS.map((x) => (
            <div key={x.name} className="text-center pixel-corners-sm border-2 p-2" style={{ borderColor: x.color }}>
              <div className="font-mono text-[7px]" style={{ color: x.color }}>{x.name.toUpperCase()}</div>
              <div className="font-body text-base text-paper tabular-nums">{x.min.toLocaleString()}</div>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
