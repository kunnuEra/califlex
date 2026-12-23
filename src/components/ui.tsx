import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "../utils/cn";
import { tierFor } from "../store";
import { subscribeToasts, type Notif } from "../lib/notify";
import { sfxNotify } from "../lib/audio";

/* ============================== Tier badge ==============================
   Level ke hisaab se glow + sheen animation.
   --tier-color : tier ka rang
   --tier-glow  : kitni door tak chamke (px)
   --tier-speed : animation kitni tez (upar level = tez)
======================================================================= */
export function TierBadge({ xp, small, showXp }: { xp: number; small?: boolean; showXp?: boolean }) {
  const t = tierFor(xp);
  const Icon = t.icon;
  return (
    <span
      className={cn(
        "tier-badge pixel-corners-sm inline-flex items-center gap-1.5 font-mono uppercase tracking-wider border-2 bg-panel",
        small ? "text-[8px] px-1.5 py-[3px]" : "text-[9.5px] px-2 py-1",
      )}
      style={
        {
          color: t.color,
          borderColor: t.color,
          "--tier-color": t.color,
          "--tier-glow": `${t.glow}px`,
          "--tier-speed": t.speed,
        } as React.CSSProperties
      }
      title={`${t.name}${showXp ? ` · ${xp.toLocaleString()} XP` : ""}`}
    >
      <Icon className={cn("tier-icon shrink-0", small ? "w-2.5 h-2.5" : "w-3 h-3")} strokeWidth={2.6} style={{ color: t.color }} />
      {t.name}
      {showXp && <span className="text-dust normal-case">· {xp.toLocaleString()} XP</span>}
    </span>
  );
}

/** Bade profile wala tier ring — halo + icon animation */
export function TierHalo({ xp, size = 92 }: { xp: number; size?: number }) {
  const t = tierFor(xp);
  const Icon = t.icon;
  return (
    <div
      className="tier-halo grid place-items-center border-2 bg-panel shrink-0"
      style={
        {
          width: size,
          height: size,
          borderColor: t.color,
          color: t.color,
          "--tier-color": t.color,
          "--tier-glow": `${t.glow + 8}px`,
          "--tier-speed": t.speed,
        } as React.CSSProperties
      }
    >
      <Icon className="tier-icon" style={{ width: size * 0.42, height: size * 0.42, color: t.color }} strokeWidth={2.2} />
    </div>
  );
}

/* ================================ Avatar =============================== */
export function Avatar({ name, src, hue = 48, size = 40, ring }: { name: string; src?: string | null; hue?: number; size?: number; ring?: string }) {
  const initials = (name || "?")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div
      className="relative shrink-0 grid place-items-center font-mono overflow-hidden border-2"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.3,
        background: src ? undefined : `hsl(${hue} 60% 22%)`,
        color: "#fff",
        borderColor: ring ?? "var(--line2)",
      }}
    >
      {src ? <img src={src} alt={name} className="w-full h-full object-cover pixelated" /> : initials}
    </div>
  );
}

/* ================================ Label ================================ */
export function Label({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 mb-3 mt-7 first:mt-0", className)}>
      <h2 className="flex items-center gap-2.5 font-mono text-[10px] tracking-[0.2em] text-paper uppercase">
        <span className="inline-block w-2.5 h-2.5 bg-accent px-shadow-sm" />
        {children}
      </h2>
      {right}
    </div>
  );
}

/* ================================ Button =============================== */
export function Btn({
  children,
  onClick,
  variant = "primary",
  className,
  disabled,
  type = "button",
  full,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger" | "soft";
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  full?: boolean;
}) {
  const v = {
    primary: "bg-accent text-onaccent border-accent hover:bg-accent-hot",
    ghost: "bg-panel text-paper border-line2 hover:border-accent hover:text-accent",
    soft: "bg-panel2 text-paper border-line hover:border-line2",
    danger: "bg-panel text-blood border-blood/70 hover:border-blood hover:bg-blood hover:text-onaccent",
  }[variant];
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "px-btn pixel-corners-sm inline-flex items-center justify-center gap-2 border-2 font-mono uppercase tracking-wider text-[10px] leading-none px-4 py-3",
        v,
        full && "w-full",
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ================================ Card ================================= */
export function Card({ children, className, hot, onClick }: { children: ReactNode; className?: string; hot?: boolean; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn(hot ? "card-hot" : "card", "pixel p-4", onClick && "px-btn cursor-pointer", className)}>
      {children}
    </div>
  );
}

/* ============================ Segmented ================================ */
export function Seg<T extends string>({ value, options, onChange, className }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cn("pixel-corners-sm flex p-1 bg-panel border-2 border-line gap-1", className)}>
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "px-btn flex-1 py-2.5 px-2 font-mono text-[9.5px] uppercase tracking-wider whitespace-nowrap border-2",
            value === o.id ? "bg-accent text-onaccent border-accent" : "text-dust border-transparent hover:text-paper",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ================================ Bar ================================== */
export function Bar({ pct, color = "var(--accent)", striped }: { pct: number; color?: string; striped?: boolean }) {
  return (
    <div className="h-3 bg-panel2 border-2 border-line overflow-hidden">
      <div className={cn("h-full transition-all duration-300", striped && "stripes")} style={{ width: `${Math.min(100, Math.max(0, pct * 100))}%`, background: color }} />
    </div>
  );
}

/* ================================ Input ================================ */
export function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  icon,
  prefix,
  maxLength,
  mono,
  type = "text",
  inputMode,
  autoCapitalize,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  icon?: ReactNode;
  prefix?: string;
  maxLength?: number;
  mono?: boolean;
  type?: string;
  inputMode?: "text" | "email" | "numeric";
  autoCapitalize?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.18em] text-dust mb-2">
        {icon}
        {label}
      </span>
      <span className={cn("pixel-corners-sm flex items-center bg-panel2 border-2 px-3", error ? "border-blood" : "border-line2 focus-within:border-accent")}>
        {prefix && <span className="text-dust font-mono text-sm mr-1">{prefix}</span>}
        <input
          className={cn("flex-1 bg-transparent py-3 text-paper placeholder:text-dust/60 caret-accent min-w-0", mono ? "font-mono text-sm" : "font-body text-xl", error && "border-none")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          type={type}
          inputMode={inputMode}
          autoCapitalize={autoCapitalize as never}
          autoComplete={autoComplete}
        />
      </span>
      {(error || hint) && <span className={cn("block mt-1.5 font-body text-base", error ? "text-blood" : "text-dust")}>{error || hint}</span>}
    </label>
  );
}

/* ================================ Sheet ================================ */
export function Sheet({ open, onClose, children, title, wide }: { open: boolean; onClose: () => void; children: ReactNode; title: string; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/80" onClick={onClose} />
      <div className={cn("relative w-full card pixel-corners p-5 rise max-h-[88vh] overflow-y-auto noscroll", wide ? "max-w-lg" : "max-w-md")}>
        <div className="flex items-center justify-between mb-4 gap-3">
          <h3 className="font-mono text-[11px] tracking-[0.18em] uppercase text-paper flex items-center gap-2.5">
            <span className="inline-block w-2.5 h-2.5 bg-accent" />
            {title}
          </h3>
          <button onClick={onClose} className="px-btn text-dust hover:text-blood" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ================================ Toast ================================
   Notification pop — upar se slide-in, pixel style.
===================================================================== */
const KIND_COLOR: Record<string, string> = {
  rep: "var(--accent)",
  set: "var(--mint)",
  step: "var(--accent)",
  chat: "var(--accent2)",
  duel: "var(--blood)",
  warn: "var(--blood)",
  info: "var(--line2)",
};

export function ToastHost({ onSound = true }: { onSound?: boolean }) {
  const [items, setItems] = useState<(Notif & { leaving?: boolean })[]>([]);

  useEffect(
    () =>
      subscribeToasts((n) => {
        if (!n) {
          // legacy clear signal: drop the oldest leaving toast, else the top one
          setItems((p) => {
            const leavingIdx = p.findIndex((x) => x.leaving);
            return leavingIdx >= 0 ? p.filter((_, i) => i !== leavingIdx) : p.slice(1);
          });
          return;
        }
        if (n.gone) {
          // final removal after the leaving animation — by id, never stuck
          setItems((p) => p.filter((x) => x.id !== n.id));
          return;
        }
        if (n.leaving) {
          // expiry update for an existing toast: mark it leaving in place,
          // do NOT prepend a duplicate (that was the stuck-toast bug)
          setItems((p) => p.map((x) => (x.id === n.id ? { ...x, leaving: true } : x)));
          return;
        }
        if (onSound) sfxNotify();
        setItems((p) => [n, ...p.filter((x) => x.id !== n.id)].slice(0, 3));
      }),
    [onSound],
  );

  if (!items.length) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[95] flex flex-col items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pointer-events-none">
      {items.map((n) => (
        <div
          key={n.id}
          className={cn("w-full max-w-md card pixel-corners-sm px-3.5 py-2.5 flex items-start gap-3", n.leaving ? "toast-out" : "toast-in")}
          style={{ borderColor: KIND_COLOR[n.kind] ?? "var(--line2)" }}
        >
          <span className="mt-1 w-2 h-2 shrink-0" style={{ background: KIND_COLOR[n.kind] ?? "var(--accent)" }} />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[9.5px] uppercase tracking-wider" style={{ color: KIND_COLOR[n.kind] ?? "var(--accent)" }}>
              {n.kind}
            </div>
            <div className="font-body text-lg text-paper leading-tight break-words">{n.title}</div>
            {n.body && <div className="font-body text-base text-dust leading-tight break-words">{n.body}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/* =============================== Helpers =============================== */
export function fmtTimeLeft(ms: number) {
  if (ms <= 0) return "ENDED";
  const h = Math.floor(ms / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3);
  if (h >= 24) return `${Math.floor(h / 24)}D ${h % 24}H`;
  return `${h}H ${m}M`;
}

export function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "NOW";
  if (s < 3600) return `${Math.floor(s / 60)}M`;
  if (s < 86400) return `${Math.floor(s / 3600)}H`;
  return `${Math.floor(s / 86400)}D`;
}

export function clock(ts: number) {
  return new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}
