import { useRef, useState } from "react";
import { Bell, Camera, Check, Eye, EyeOff, Lock, MapPin, Palette, RotateCcw, Trash2, User, Volume2, Zap } from "lucide-react";
import { Btn, Field, Label, Sheet, TierHalo } from "../components/ui";
import { THEMES, type ThemeId } from "../theme";
import { INDIAN_STATES, maskUpi, streak, tierFor, totals, useStore, xpOf, validHandle, validUpi } from "../store";
import { cn } from "../utils/cn";
import { notify, requestNotifyPermission, notifyPermission } from "../lib/notify";
import { setVoiceEnabled } from "../lib/voice";
import { setVolume, sfxGo, unlockAudio } from "../lib/audio";

function Toggle({ label, desc, value, onChange, icon }: { label: string; desc?: string; value: boolean; onChange: (v: boolean) => void; icon?: React.ReactNode }) {
  return (
    <button
      onClick={() => onChange(!value)}
      className="px-btn w-full flex items-center justify-between gap-4 border-2 border-line bg-panel px-4 py-3.5 text-left hover:border-line2"
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2 font-mono text-[9px] text-paper tracking-wider">
          {icon}
          {label}
        </span>
        {desc && <span className="block font-body text-base text-dust leading-tight mt-1">{desc}</span>}
      </span>
      <span className={cn("relative w-12 h-6 border-2 shrink-0", value ? "border-accent bg-accent/20" : "border-line2 bg-panel2")}>
        <span className={cn("absolute top-0.5 w-4 h-4 transition-all duration-150", value ? "left-6 bg-accent" : "left-0.5 bg-dust")} />
      </span>
    </button>
  );
}

export default function Profile() {
  const { s, set, reset } = useStore();
  const file = useRef<HTMLInputElement>(null);
  const xp = xpOf(s);
  const t = totals(s);
  const tier = tierFor(xp);
  const [showUpi, setShowUpi] = useState(false);
  const [xpHelp, setXpHelp] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const onFile = (f?: File) => {
    if (!f) return;
    const img = new Image();
    const r = new FileReader();
    r.onload = () => {
      img.onload = () => {
        const c = document.createElement("canvas");
        const size = 256;
        c.width = c.height = size;
        const ctx = c.getContext("2d")!;
        const m = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
        set((p) => ({ ...p, profile: { ...p.profile, avatar: c.toDataURL("image/jpeg", 0.82) } }));
      };
      img.src = r.result as string;
    };
    r.readAsDataURL(f);
  };

  const askNotify = async (v: boolean) => {
    if (v) {
      const p = await requestNotifyPermission();
      if (p !== "granted") return notify("Notifications are turned off", "Enable them in your browser settings to receive alerts.", { kind: "warn" });
    }
    set((p) => ({ ...p, settings: { ...p.settings, notifySystem: v } }));
  };

  return (
    <>
      {/* ---------------- identity card ---------------- */}
      <div className="card pixel p-5 relative overflow-hidden">
        <div className="absolute inset-0 grid-bg opacity-40" />
        <div className="relative flex items-center gap-4">
          <button onClick={() => file.current?.click()} className="relative px-btn shrink-0" aria-label="Change photo">
            <TierHalo xp={xp} size={84} />
            {s.profile.avatar && (
              <span className="absolute inset-0 grid place-items-center overflow-hidden" style={{ margin: 8 }}>
                <img src={s.profile.avatar} alt="" className="w-full h-full object-cover pixelated" />
              </span>
            )}
            <span className="absolute -bottom-1 -right-1 w-7 h-7 bg-accent text-onaccent grid place-items-center border-2 border-bg">
              <Camera className="w-3.5 h-3.5" />
            </span>
          </button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[12px] text-paper truncate">{s.profile.name || "ATHLETE"}</div>
            <div className="font-mono text-[8px] text-dust truncate mt-1">@{s.profile.handle || "—"}</div>
            <div className="mt-2 flex items-center gap-1.5 font-body text-base text-dust">
              <MapPin className="w-3 h-3 text-accent shrink-0" />
              <span className="truncate">{s.profile.city ? `${s.profile.city}, ${s.profile.stateName}` : "—"}</span>
            </div>
          </div>
        </div>

        <div className="relative grid grid-cols-4 gap-2 mt-5 text-center">
          {[
            ["XP", xp.toLocaleString()],
            ["PUSH-UPS", t.pushup.toLocaleString()],
            ["STEPS", t.steps.toLocaleString()],
            ["STREAK", String(streak(s))],
          ].map(([k, v]) => (
            <div key={k}>
              <div className="font-body text-2xl text-paper tabular-nums leading-none">{v}</div>
              <div className="font-mono text-[6.5px] tracking-widest text-dust mt-1">{k}</div>
            </div>
          ))}
        </div>

        {/* UPI — private, masked */}
        <div className="relative mt-4 pixel-corners-sm bg-panel2 border-2 border-line px-3 py-2.5 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="font-mono text-[7.5px] tracking-wider text-dust shrink-0">UPI</span>
          <span className="font-mono text-[10px] text-paper flex-1 truncate">{s.profile.upi ? (showUpi ? s.profile.upi : maskUpi(s.profile.upi)) : "NOT SET"}</span>
          {s.profile.upi && (
            <button onClick={() => setShowUpi(!showUpi)} className="px-btn text-dust hover:text-accent shrink-0" aria-label="Toggle UPI visibility">
              {showUpi ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {s.profile.bio && <p className="relative font-body text-lg text-dust mt-3 leading-snug">{s.profile.bio}</p>}

        <button onClick={() => setXpHelp(true)} className="relative mt-3 w-full text-left px-btn">
          <div className="flex items-center justify-between font-mono text-[8px] text-dust hover:text-accent">
            <span>
              {tier.name.toUpperCase()} · {tier.next ? `${(tier.next.min - xp).toLocaleString()} XP TO ${tier.next.name.toUpperCase()}` : "MAX LEVEL"}
            </span>
            <span className="text-accent">WHAT IS XP? →</span>
          </div>
        </button>
      </div>

      {/* ---------------- edit ---------------- */}
      <Label>EDIT PROFILE</Label>
      <div className="space-y-3">
        <Field label="Display name" value={s.profile.name} onChange={(v) => set((p) => ({ ...p, profile: { ...p.profile, name: v } }))} maxLength={30} icon={<User className="w-3 h-3" />} />
        <Field
          label="Username"
          value={s.profile.handle}
          prefix="@"
          onChange={(v) => set((p) => ({ ...p, profile: { ...p.profile, handle: v.toLowerCase().replace(/[^a-z0-9._]/g, "") } }))}
          maxLength={20}
          error={s.profile.handle && !validHandle(s.profile.handle) ? "Use 3–20 characters: lowercase letters, numbers, periods, or underscores." : undefined}
        />
        <Field label="Bio" value={s.profile.bio} onChange={(v) => set((p) => ({ ...p, profile: { ...p.profile, bio: v } }))} maxLength={120} />
        <Field
          label="UPI ID (private)"
          value={s.profile.upi}
          mono
          onChange={(v) => set((p) => ({ ...p, profile: { ...p.profile, upi: v.trim() } }))}
          placeholder="yourname@okaxis"
          error={s.profile.upi && !validUpi(s.profile.upi) ? "Format: name@bank" : undefined}
          hint="Used only to receive rewards — never shown publicly"
        />
        <div className="grid grid-cols-2 gap-2">
          <Field label="City" value={s.profile.city} onChange={(v) => set((p) => ({ ...p, profile: { ...p.profile, city: v } }))} maxLength={40} icon={<MapPin className="w-3 h-3" />} />
          <label className="block">
            <span className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-dust mb-2 block">State</span>
            <select
              className="pixel-corners-sm w-full bg-panel2 border-2 border-line2 px-3 py-3 font-mono text-sm text-paper focus:border-accent"
              value={s.profile.stateName}
              onChange={(e) => set((p) => ({ ...p, profile: { ...p.profile, stateName: e.target.value } }))}
            >
              <option value="">—</option>
              {INDIAN_STATES.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* ---------------- KUX PIXEL themes ---------------- */}
      <Label right={<Palette className="w-4 h-4 text-dust" />}>KUX PIXEL</Label>
      <p className="font-body text-base text-dust mb-3 leading-snug">Choose a pixel-art theme inspired by WebKux Player. Your selection updates the app's buttons, borders, icons, and accent glow.</p>
      <div className="grid grid-cols-2 gap-2">
        {THEMES.map((th) => {
          const on = s.theme === th.id;
          return (
            <button
              key={th.id}
              onClick={() => {
                unlockAudio();
                sfxGo();
                set((p) => ({ ...p, theme: th.id as ThemeId, customAccent: "" }));
              }}
              className={cn("px-btn text-left border-2 p-3", on ? "border-accent" : "border-line hover:border-line2")}
              style={{ background: th.vars.bg }}
            >
              <div className="flex gap-1 mb-2">
                {[th.vars.accent, th.vars.accent2, th.vars.paper].map((c, i) => (
                  <span key={i} className="w-4 h-4 border border-black/30" style={{ background: c }} />
                ))}
              </div>
              <div className="font-mono text-[8px] tracking-wider" style={{ color: th.vars.paper }}>
                {th.name}
              </div>
              <div className="font-mono text-[6px] tracking-[0.15em] mt-1" style={{ color: th.vars.dust }}>
                {th.tag}
              </div>
              {on && (
                <div className="mt-2 flex items-center gap-1 font-mono text-[7px]" style={{ color: th.vars.accent }}>
                  <Check className="w-3 h-3" /> ACTIVE
                </div>
              )}
            </button>
          );
        })}
      </div>

      <label className="card pixel-corners-sm mt-2 p-3 flex items-center gap-3">
        <input
          type="color"
          aria-label="Custom accent"
          value={s.customAccent || "#ffd60a"}
          onChange={(e) => set((p) => ({ ...p, theme: "kuxyellow", customAccent: e.target.value }))}
          className="w-10 h-10 border-2 border-line2 bg-transparent cursor-pointer shrink-0"
        />
        <span className="flex-1 min-w-0">
          <b className="font-mono text-[9px] text-paper block">CUSTOM ACCENT</b>
          <span className="font-body text-base text-dust block leading-tight">Pick your color — applied across the whole app</span>
        </span>
        <span className="font-mono text-[8px] text-dust shrink-0">{(s.customAccent || "#ffd60a").toUpperCase()}</span>
      </label>

      {/* ---------------- settings ---------------- */}
      <Label>SETTINGS</Label>
      <div className="space-y-2">
        <Toggle label="SOUND" desc="Sounds for reps, rejections, countdowns, and chat" value={s.settings.sound} icon={<Volume2 className="w-3.5 h-3.5 text-accent" />} onChange={(v) => set((p) => ({ ...p, settings: { ...p.settings, sound: v } }))} />
        <Toggle label="VOICE GUIDE" desc="Speaks pose instructions aloud" value={s.settings.voice} icon={<Zap className="w-3.5 h-3.5 text-accent" />} onChange={(v) => { setVoiceEnabled(v); set((p) => ({ ...p, settings: { ...p.settings, voice: v } })) }} />
        <Toggle label="HAPTICS" desc="Vibrate when reps or steps are counted" value={s.settings.haptics} onChange={(v) => set((p) => ({ ...p, settings: { ...p.settings, haptics: v } }))} />
        <Toggle label="SYSTEM NOTIFICATIONS" desc="Get a notification when a set is complete" value={s.settings.notifySystem} icon={<Bell className="w-3.5 h-3.5 text-accent" />} onChange={askNotify} />
        <Toggle label="REDUCE MOTION" desc="Reduce or disable animation effects" value={s.settings.reduceMotion} onChange={(v) => set((p) => ({ ...p, settings: { ...p.settings, reduceMotion: v } }))} />

        <div className="border-2 border-line bg-panel px-4 py-3.5">
          <div className="font-mono text-[9px] text-paper tracking-wider mb-2">VOLUME</div>
          <input
            type="range"
            className="tv-range w-full"
            min={0}
            max={1}
            step={0.05}
            value={s.settings.volume}
            onChange={(e) => {
              const v = +e.target.value;
              setVolume(v);
              set((p) => ({ ...p, settings: { ...p.settings, volume: v } }));
            }}
          />
        </div>
      </div>

      {/* ---------------- data ---------------- */}
      <Label>DATA</Label>
      <div className="pixel-corners bg-panel border-2 border-line px-4 py-3.5 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-mono text-[9px] text-paper">RESET EVERYTHING</p>
          <p className="font-body text-base text-dust leading-tight mt-1">Your profile, workouts, and chats will be deleted. This cannot be undone.</p>
        </div>
        <Btn variant="danger" onClick={() => setConfirmReset(true)}>
          <Trash2 className="w-3 h-3" /> WIPE
        </Btn>
      </div>

      <div className="mt-6 text-center">
        <div className="font-mono text-[8px] tracking-[0.3em] text-dust">
          CALIFLEX v0.3.2 · MADE BY <span className="text-accent">KUX.7X</span>
        </div>
        <div className="font-mono text-[6.5px] tracking-[0.2em] text-dust mt-2">YOUR DATA STAYS ON THIS DEVICE</div>
      </div>

      <Sheet open={xpHelp} onClose={() => setXpHelp(false)} title="WHAT IS XP?">
        <p className="font-body text-lg text-dust leading-snug mb-3">
          XP is your total workout score. It sets your rank: Bronze → Gold → Platinum → Diamond. The higher the level, the brighter the badge glows.
        </p>
        <div className="font-body text-base text-dust leading-snug">
          1 push-up = 2 XP · 1 squat = 1.5 XP · 50 steps = 1 XP · joining a challenge = 50 XP · winning a duel = 100 XP · rejected reps = 0 XP
        </div>
      </Sheet>

      <Sheet open={confirmReset} onClose={() => setConfirmReset(false)} title="RESET EVERYTHING?">
        <p className="font-body text-lg text-dust mb-4 leading-snug">Your profile, workouts, chats, and photos will be deleted. This cannot be undone.</p>
        <div className="grid grid-cols-2 gap-2">
          <Btn variant="ghost" full onClick={() => setConfirmReset(false)}>
            CANCEL
          </Btn>
          <Btn variant="danger" full onClick={() => { reset(); setConfirmReset(false); }}>
            <RotateCcw className="w-3 h-3" /> WIPE IT
          </Btn>
        </div>
      </Sheet>

      {notifyPermission() === "denied" && (
        <div className="mt-3 font-body text-base text-blood text-center">System notifications are blocked. Enable them in your browser settings to receive alerts.</div>
      )}
    </>
  );
}
