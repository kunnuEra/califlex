import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Crown, Plus, Swords, Timer, Trash2, Trophy, X } from "lucide-react";
import { Avatar, Bar, Btn, Field, Label, Seg, Sheet, fmtTimeLeft } from "../components/ui";
import { net, type PeerInfo, type Wire } from "../lib/p2p";
import { uid, useStore, xpOf, type Challenge, type Metric } from "../store";
import { cn } from "../utils/cn";
import { notify } from "../lib/notify";
import { sfxMilestone, sfxPeer } from "../lib/audio";

const DUEL_MIN = 10;

interface DuelState {
  id: string;
  peerId: string;
  metric: Metric;
  endsAt: number;
  my: number;
  them: number;
  status: "incoming" | "waiting" | "live" | "done";
  won?: boolean;
}

export default function Arena() {
  const { s, set } = useStore();
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [creating, setCreating] = useState(false);
  const [duel, setDuel] = useState<DuelState | null>(null);
  const [tick, setTick] = useState(0);
  const sRef = useRef(s);
  useEffect(() => {
    sRef.current = s;
  }, [s]);

  /* ---------- network ---------- */
  useEffect(() => {
    const off = net.subscribe({
      onPeers: setPeers,
      onWire: (w: Wire) => {
        if (w.t !== "duel") return;
        const cur = sRef.current;
        if (w.action === "offer") {
          sfxPeer(true);
          notify("Duel invite received!", `${cur.peers[w.id]?.name ?? "Friend"} — ${w.metric?.toUpperCase()}`, { kind: "duel", system: true });
          setDuel({ id: w.id, peerId: w.id, metric: (w.metric as Metric) ?? "pushup", endsAt: Date.now() + DUEL_MIN * 60000, my: 0, them: 0, status: "incoming" });
        } else if (w.action === "accept") {
          setDuel((d) => (d && d.id === w.id ? { ...d, status: "live", endsAt: Date.now() + DUEL_MIN * 60000 } : d));
        } else if (w.action === "reject") {
          setDuel((d) => (d && d.id === w.id ? { ...d, status: "waiting" } : d));
        } else if (w.action === "score") {
          setDuel((d) => (d && d.id === w.id ? { ...d, them: w.score ?? 0 } : d));
        } else if (w.action === "end") {
          setDuel((d) => (d && d.id === w.id ? { ...d, status: "done" } : d));
        }
      },
    });
    return off;
  }, []);

  /* ---------- duel timer + live score broadcast ---------- */
  useEffect(() => {
    if (!duel || duel.status !== "live") return;
    const id = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(id);
  }, [duel]);

  const myScore = useMemo(() => {
    if (!duel) return 0;
    const l = s.live;
    if (!l) return 0;
    return duel.metric === "pushup" ? l.pushup : duel.metric === "squat" ? l.squat : l.steps;
  }, [duel, s.live]);

  useEffect(() => {
    if (!duel || duel.status !== "live") return;
    if (myScore === duel.my) return;
    setDuel((d) => (d ? { ...d, my: myScore } : d));
    net.send({ t: "duel", id: duel.id, action: "score", score: myScore });
  }, [myScore, duel]);

  useEffect(() => {
    if (!duel || duel.status !== "live") return;
    if (Date.now() < duel.endsAt) return;
    const won = myScore > duel.them;
    setDuel((d) => (d ? { ...d, status: "done", won } : d));
    net.send({ t: "duel", id: duel.id, action: "end" });
    if (won) sfxMilestone();
    notify(won ? "DUEL JEET GAYA! 🏆" : "Duel hard gaya", `${myScore} — ${duel.them}`, { kind: "duel", system: true, ms: 4000 });
    set((p) => ({
      ...p,
      challenges: [
        {
          id: duel.id,
          title: `1v1 DUEL · ${duel.metric.toUpperCase()}`,
          desc: `${DUEL_MIN} min · ${myScore} vs ${duel.them}`,
          metric: duel.metric,
          goal: 0,
          hours: DUEL_MIN / 60,
          createdAt: Date.now(),
          mine: true,
          opponent: duel.peerId,
          myScore,
          theirScore: duel.them,
        },
        ...p.challenges,
      ].slice(0, 60),
    }));
  }, [tick, duel, myScore, set]);

  const startDuel = (peerId: string, metric: Metric) => {
    const id = uid();
    net.send({ t: "duel", id, action: "offer", metric });
    setDuel({ id, peerId, metric, endsAt: Date.now() + DUEL_MIN * 60000, my: 0, them: 0, status: "waiting" });
    notify("Duel invite sent", "Starts once your friend accepts", { kind: "duel" });
  };

  const acceptDuel = () => {
    if (!duel) return;
    net.send({ t: "duel", id: duel.id, action: "accept" });
    setDuel({ ...duel, status: "live", endsAt: Date.now() + DUEL_MIN * 60000 });
  };

  const left = duel ? duel.endsAt - Date.now() : 0;

  return (
    <div className="px-4 pb-32 pt-2">
      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-dust">ARENA</div>
          <h1 className="font-mono text-[15px] leading-[1.6] tracking-tight mt-2">
            REAL <span className="text-accent">BATTLES.</span>
          </h1>
        </div>
        <Btn onClick={() => setCreating(true)}>
          <Plus className="w-3.5 h-3.5" /> CREATE
        </Btn>
      </div>

      {/* ---------- live duel ---------- */}
      {duel && duel.status !== "done" && (
        <div className={cn("card pixel p-4 mb-4", duel.status === "live" && "border-accent")}>
          <div className="flex items-center gap-2 mb-3">
            <Swords className="w-4 h-4 text-accent" />
            <span className="font-mono text-[9px] tracking-wider text-paper">1V1 DUEL</span>
            <span className="ml-auto font-mono text-[10px] text-accent tabular-nums flex items-center gap-1">
              <Timer className="w-3 h-3" />
              {duel.status === "live" ? fmtTimeLeft(left) : duel.status === "waiting" ? "WAITING…" : "INVITE"}
            </span>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <ScoreCol label="YOU" score={duel.my} accent />
            <div className="text-center font-mono text-[14px] text-dust">VS</div>
            <ScoreCol label={peers.find((p) => p.id === duel.peerId)?.name?.split(" ")[0]?.toUpperCase() ?? "FRIEND"} score={duel.them} />
          </div>

          {duel.status === "incoming" && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Btn variant="ghost" full onClick={() => { net.send({ t: "duel", id: duel.id, action: "reject" }); setDuel(null); }}>
                <X className="w-3.5 h-3.5" /> NO
              </Btn>
              <Btn full onClick={acceptDuel}>
                <Check className="w-3.5 h-3.5" /> ACCEPT
              </Btn>
            </div>
          )}

          {duel.status === "waiting" && (
            <div className="mt-4">
              <div className="font-body text-base text-dust text-center mb-3 leading-snug">
                Invite sent. The scoreboard goes live here once your friend accepts.
                <br />
                <span className="text-accent">Log reps in the Train tab — they'll appear here automatically.</span>
              </div>
              <Btn variant="ghost" full onClick={() => setDuel(null)}>
                CANCEL
              </Btn>
            </div>
          )}

          {duel.status === "live" && (
            <div className="mt-4 font-body text-base text-dust text-center leading-snug">
              Log reps in Train — scores broadcast here in real time.
            </div>
          )}
        </div>
      )}

      {/* ---------- duel result ---------- */}
      {duel?.status === "done" && (
        <div className={cn("card pixel p-4 mb-4", duel.won ? "border-mint" : "border-blood")}>
          <div className="flex items-center gap-2 mb-2">
            {duel.won ? <Crown className="w-4 h-4 text-mint" /> : <Trophy className="w-4 h-4 text-blood" />}
            <span className="font-mono text-[10px] text-paper">{duel.won ? "WINNER" : "DEFEAT"}</span>
            <span className="ml-auto font-mono text-[9px] text-dust tabular-nums">
              {duel.my} — {duel.them}
            </span>
          </div>
          <Btn variant="ghost" full onClick={() => setDuel(null)}>
            CLOSE
          </Btn>
        </div>
      )}

      {/* ---------- challenge a friend ---------- */}
      <Label right={<span className="font-mono text-[7.5px] text-dust">{peers.length} CONNECTED</span>}>CHALLENGE A FRIEND</Label>
      {peers.length === 0 ? (
        <div className="card pixel p-4 text-center">
          <p className="font-body text-lg text-dust leading-snug">
            No connected friends. <b className="text-paper">Social → CHATS → HOST/JOIN</b> to add one, then send a duel from here.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {peers.map((p) => (
            <div key={p.id} className="card pixel-corners-sm p-3 flex items-center gap-3">
              <Avatar name={p.name} size={40} ring="var(--mint)" />
              <div className="flex-1 min-w-0">
                <div className="font-body text-lg text-paper truncate leading-tight">{p.name}</div>
                <div className="font-mono text-[7px] text-dust truncate">@{p.handle}</div>
              </div>
              <Btn variant="soft" className="!px-3 !py-2 !text-[8px]" onClick={() => startDuel(p.id, "pushup")}>
                <Swords className="w-3 h-3" /> DUEL
              </Btn>
            </div>
          ))}
        </div>
      )}

      {/* ---------- my challenges ---------- */}
      <Label>MY CHALLENGES</Label>
      {s.challenges.length === 0 ? (
        <div className="card pixel p-4 text-center">
          <p className="font-body text-lg text-dust leading-snug">No challenges yet. Tap CREATE above to make one — set a goal and the timer runs.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {s.challenges.map((c) => (
            <ChallengeRow key={c.id} c={c} />
          ))}
        </div>
      )}

      {/* ---------- local leaderboard ---------- */}
      <Label>LEADERBOARD · REAL LOG ONLY</Label>
      <div className="card pixel divide-y-2 divide-line">
        <Row name={s.profile.name || "YOU"} handle={s.profile.handle} xp={xpOf(s)} me />
        {peers.map((p) => (
          <Row key={p.id} name={p.name} handle={p.handle} xp={p.xp ?? 0} />
        ))}
        {peers.length === 0 && <div className="p-3.5 font-body text-base text-dust">Connect friends to build a real ranking here. (No fake users are shown.)</div>}
      </div>

      <div className="mt-3 pixel-corners bg-panel border-2 border-line p-3 flex items-center gap-2.5 opacity-80">
        <Trophy className="w-4 h-4 text-dust shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="font-mono text-[8px] tracking-wider text-paper">GLOBAL WEEKLY LEADERBOARD</div>
          <div className="font-body text-base text-dust leading-snug">Public competition for all users — coming soon.</div>
        </div>
        <span className="font-mono text-[7px] tracking-wider text-accent border-2 border-accent px-2 py-1 shrink-0">COMING SOON</span>
      </div>

      <CreateSheet open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function ScoreCol({ label, score, accent }: { label: string; score: number; accent?: boolean }) {
  return (
    <div className="text-center">
      <div className={cn("font-mono text-[7.5px] tracking-wider mb-1 truncate", accent ? "text-accent" : "text-dust")}>{label}</div>
      <div key={score} className={cn("font-body text-5xl leading-none tabular-nums pop", accent ? "text-accent" : "text-paper")}>
        {score}
      </div>
    </div>
  );
}

function Row({ name, handle, xp, me }: { name: string; handle: string; xp: number; me?: boolean }) {
  return (
    <div className={cn("cv-auto flex items-center gap-3 px-3.5 py-3", me && "bg-panel2")}>
      <div className={cn("w-7 h-7 grid place-items-center border-2 font-mono text-[8px] shrink-0", me ? "border-accent text-accent" : "border-line text-dust")}>{me ? "★" : "•"}</div>
      <div className="flex-1 min-w-0">
        <div className="font-body text-lg text-paper truncate leading-tight">{name}</div>
        <div className="font-mono text-[7px] text-dust truncate">@{handle}</div>
      </div>
      <div className="font-body text-xl text-accent tabular-nums shrink-0">{xp.toLocaleString()}</div>
    </div>
  );
}

function ChallengeRow({ c }: { c: Challenge }) {
  const { s, set } = useStore();
  const live = Date.now() < c.createdAt + c.hours * 3600e3;
  // progress = challenge banne ke BAAD ke asli sessions (fake nahi)
  const done = s.sessions
    .filter((x) => x.at >= c.createdAt && (c.metric === "steps" ? x.type === "run" : x.type === c.metric))
    .reduce((a, x) => a + x.reps, 0);
  const progress = c.goal > 0 ? Math.min(1, done / c.goal) : 0;
  return (
    <div className="card pixel-corners-sm p-3">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-body text-lg text-paper leading-tight truncate">{c.title}</div>
          <div className="font-mono text-[7px] text-dust mt-0.5">
            {c.metric.toUpperCase()} · {c.goal > 0 ? `${c.goal} TARGET` : "MAX WINS"} · {live ? fmtTimeLeft(c.createdAt + c.hours * 3600e3 - Date.now()) : "ENDED"}
          </div>
          {c.desc && <div className="font-body text-base text-dust mt-1 leading-tight">{c.desc}</div>}
        </div>
        <button
          onClick={() => set((p) => ({ ...p, challenges: p.challenges.filter((x) => x.id !== c.id) }))}
          className="px-btn text-dust hover:text-blood shrink-0 p-1"
          aria-label="Delete challenge"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      {c.goal > 0 && (
        <div className="mt-2.5">
          <Bar pct={progress} />
          <div className="font-mono text-[7px] text-dust mt-1.5 tabular-nums">
            {done.toLocaleString()} / {c.goal.toLocaleString()} · {Math.round(progress * 100)}%
          </div>
        </div>
      )}
    </div>
  );
}

function CreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { set } = useStore();
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<Metric>("pushup");
  const [goal, setGoal] = useState("100");
  const [hours, setHours] = useState("24");

  const create = () => {
    const c: Challenge = {
      id: uid(),
      title: title.trim() || `${metric.toUpperCase()} CHALLENGE`,
      desc: "",
      metric,
      goal: Math.max(0, parseInt(goal || "0", 10) || 0),
      hours: Math.max(1, parseFloat(hours) || 24),
      createdAt: Date.now(),
      mine: true,
    };
    set((p) => ({ ...p, challenges: [c, ...p.challenges] }));
    notify("Challenge ban gaya", c.title, { kind: "info" });
    onClose();
    setTitle("");
  };

  return (
    <Sheet open={open} onClose={onClose} title="NAYA CHALLENGE">
      <div className="space-y-3">
        <Field label="Title" value={title} onChange={setTitle} placeholder="Monday Push-up Blitz" maxLength={40} />
        <div>
          <div className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-dust mb-2">METRIC</div>
          <Seg<Metric>
            value={metric}
            onChange={setMetric}
            options={[
              { id: "pushup", label: "PUSH-UPS" },
              { id: "squat", label: "SQUATS" },
              { id: "steps", label: "STEPS" },
            ]}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Goal (0 = max wins)" value={goal} onChange={setGoal} mono inputMode="numeric" />
          <Field label="Duration (hours)" value={hours} onChange={setHours} mono inputMode="numeric" />
        </div>
        <Btn full onClick={create} disabled={!title.trim()}>
          <Plus className="w-3.5 h-3.5" /> CREATE
        </Btn>
        <p className="font-body text-base text-dust leading-snug">
          Note: This challenge is saved on your device. Connect via Social to send it to a friend — the 1v1 duel then runs in real time.
        </p>
      </div>
    </Sheet>
  );
}
