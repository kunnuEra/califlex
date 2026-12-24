import { useEffect, useRef, useState } from "react";
import { Dumbbell, MessageCircle, Trophy } from "lucide-react";
import Onboarding from "./components/Onboarding";
import { Avatar, TierBadge, ToastHost } from "./components/ui";
import { CaliGlyph } from "./components/Logos";
import { StoreProvider, useStore, xpOf } from "./store";
import Train from "./sections/Train";
import Arena from "./sections/Arena";
import Social from "./sections/Social";
import { cn } from "./utils/cn";
import { unlockAudio } from "./lib/audio";
import { primeVoices } from "./lib/voice";
import { notifyPermission, requestNotifyPermission } from "./lib/notify";
import { isNativeRunTracker, runNative } from "./lib/runNative";

const TABS = [
  { id: "train", label: "TRAIN", icon: Dumbbell },
  { id: "arena", label: "ARENA", icon: Trophy },
  { id: "social", label: "SOCIAL", icon: MessageCircle },
] as const;

function Logo() {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-9 h-9 grid place-items-center bg-accent text-onaccent pixel-corners-sm shrink-0">
        <CaliGlyph size={22} />
      </div>
      <div className="leading-none min-w-0">
        <div className="font-mono text-[12px] tracking-tight truncate">
          CALI<span className="text-accent">FLEX</span>
        </div>
        <div className="font-mono text-[6.5px] tracking-[0.28em] text-dust mt-1">AI REP ARENA</div>
      </div>
    </div>
  );
}

function Shell() {
  const { s, set } = useStore();
  const [idx, setIdx] = useState(0);
  const [socialTab, setSocialTab] = useState<"chats" | "profile">("chats");
  const pager = useRef<HTMLDivElement>(null);

  // pehli touch/tap par audio unlock (mobile policy) + voices warm up
  useEffect(() => {
    const once = () => {
      unlockAudio();
      primeVoices();
      if (s.onboarded && notifyPermission() === "default") void requestNotifyPermission();
      window.removeEventListener("pointerdown", once);
    };
    window.addEventListener("pointerdown", once, { once: false });
    return () => window.removeEventListener("pointerdown", once);
  }, [s.onboarded]);

  // Native app: onboarding ke baad ek baar notification permission maango
  // (download/first open par user ko prompt mile, baad me start par reject na ho)
  useEffect(() => {
    if (!s.onboarded || !isNativeRunTracker()) return;
    try {
      if (localStorage.getItem("califlex.notifAsked")) return;
      localStorage.setItem("califlex.notifAsked", "1");
    } catch {
      /* ignore */
    }
    void runNative.requestNotificationPermission().catch(() => {});
  }, [s.onboarded]);

  const go = (i: number) => {
    const el = pager.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setIdx(i);
  };

  useEffect(() => {
    const el = pager.current;
    if (!el) return;
    let t = 0;
    const onScroll = () => {
      cancelAnimationFrame(t);
      t = requestAnimationFrame(() => setIdx(Math.round(el.scrollLeft / el.clientWidth)));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const onResize = () => (el.scrollLeft = idx * el.clientWidth);
    window.addEventListener("resize", onResize);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(t);
    };
  }, [idx]);

  if (!s.onboarded) return <Onboarding />;

  return (
    <div className="h-[100dvh] w-full flex justify-center bg-bg">
      <div className="relative w-full max-w-md h-full flex flex-col">
        <ToastHost onSound={s.settings.sound} />

        {/* header */}
        <header className="shrink-0 flex items-center justify-between gap-3 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 border-b-2 border-line bg-bg z-10">
          <Logo />
          <div className="flex items-center gap-2.5 shrink-0">
            <TierBadge xp={xpOf(s)} showXp />
            <button
              onClick={() => {
                setSocialTab("profile");
                go(2);
              }}
              className="px-btn"
              aria-label="Open profile"
            >
              <Avatar name={s.profile.name} src={s.profile.avatar} size={34} ring="var(--accent)" />
            </button>
          </div>
        </header>

        {/* swipe pager */}
        <div ref={pager} className="flex-1 flex overflow-x-auto overflow-y-hidden snap-x snap-mandatory noscroll">
          <section className="w-full shrink-0 snap-start snap-always overflow-y-auto noscroll pt-3">
            <Train />
          </section>
          <section className="w-full shrink-0 snap-start snap-always overflow-y-auto noscroll pt-3">
            <Arena />
          </section>
          <section className="w-full shrink-0 snap-start snap-always overflow-y-auto noscroll pt-3">
            <Social tab={socialTab} setTab={setSocialTab} />
          </section>
        </div>

        {/* bottom nav + developer credit */}
        <nav className="absolute bottom-0 inset-x-0 px-4 pb-[max(env(safe-area-inset-bottom),10px)] pt-2 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)] to-transparent z-20">
          <div className="relative card pixel-corners-sm flex p-1.5">
            <div
              className="absolute top-1.5 bottom-1.5 bg-accent transition-all duration-200"
              style={{ width: `calc((100% - 12px) / 3)`, left: `calc(6px + ${idx} * (100% - 12px) / 3)` }}
            />
            {TABS.map((t, i) => (
              <button
                key={t.id}
                onClick={() => go(i)}
                className={cn("relative flex-1 flex items-center justify-center gap-1.5 py-3 font-mono text-[8.5px] tracking-wider transition-colors", idx === i ? "text-onaccent" : "text-dust")}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-center gap-1.5 mt-2">
            {TABS.map((t, i) => (
              <span key={t.id} className={cn("h-1.5 transition-all", idx === i ? "w-5 bg-accent" : "w-1.5 bg-line")} />
            ))}
          </div>
          {/* developer credit — sabse neeche */}
          <button
            onClick={() => set((p) => ({ ...p }))}
            className="mt-2 w-full text-center font-mono text-[7px] tracking-[0.28em] text-dust hover:text-accent"
            title="Developer"
          >
            MADE BY <span className="text-accent">KUX.7X</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
