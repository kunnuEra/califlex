import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Check, MapPin, Sparkles } from "lucide-react";
import { CaliGlyph, InstagramGlyph, UpiGlyph } from "./Logos";
import { Btn } from "./ui";
import { INDIAN_STATES, suggestHandles, useStore, validHandle, validUpi } from "../store";
import { cn } from "../utils/cn";
import { sfxGo, unlockAudio } from "../lib/audio";
import { primeVoices } from "../lib/voice";

/**
 * Onboarding — 4 steps: name → username → UPI → city/state
 * Terminal-minimal look: VT323 mono type, prompt-style labels, tight spacing.
 * Everything English, premium tone. All data stays on-device.
 */

/** terminal-style label:  ▸ LABEL */
function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 font-body text-base text-dust tracking-[0.14em] uppercase", className)}>
      <span className="text-accent">▸</span>
      {children}
    </div>
  );
}

/** terminal prompt line:  $ text */
function Prompt({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("font-body text-lg text-dust leading-snug", className)}>
      <span className="text-accent">$</span> {children}
    </div>
  );
}

export default function Onboarding() {
  const { finishOnboarding } = useStore();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [handleTouched, setHandleTouched] = useState(false);
  const [upi, setUpi] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);

  const sugg = useMemo(() => suggestHandles(name), [name]);

  const hOk = validHandle(handle);
  const uOk = validUpi(upi);
  const cOk = city.trim().length >= 2 && !!stateName;

  const next = () => {
    unlockAudio();
    primeVoices();
    sfxGo();
    setStep((s) => Math.min(3, s + 1));
  };
  const back = () => setStep((s) => Math.max(0, s - 1));

  const finish = () => {
    sfxGo();
    finishOnboarding({ name: name.trim(), handle, upi: upi.trim(), city: city.trim(), stateName, avatar });
  };

  // "skip for now" — saves whatever is filled; the rest can be set later from profile
  const skip = () => {
    sfxGo();
    finishOnboarding({ name: name.trim(), handle, upi: upi.trim(), city: city.trim(), stateName, avatar });
  };

  const onAvatar = (f?: File) => {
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
        setAvatar(c.toDataURL("image/jpeg", 0.8));
      };
      img.src = r.result as string;
    };
    r.readAsDataURL(f);
  };

  const STEPS = ["IDENTITY", "HANDLE", "UPI", "LOCATION"];

  // shared input classes — terminal line, borderless, caret accent
  const line = "flex-1 bg-transparent font-body text-2xl text-paper placeholder:text-dust/40 caret-accent min-w-0 outline-none";
  const box = "flex items-center gap-2 border-b-2 border-line2 focus-within:border-accent transition-colors pb-1";

  return (
    <div className="fixed inset-0 z-[90] bg-bg flex justify-center overflow-y-auto noscroll">
      <div className="w-full max-w-md min-h-full flex flex-col px-6 pt-[max(env(safe-area-inset-top),32px)] pb-[max(env(safe-area-inset-bottom),24px)]">
        {/* brand */}
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 grid place-items-center bg-accent text-onaccent pixel-corners-sm shrink-0">
            <CaliGlyph size={24} />
          </div>
          <div className="min-w-0">
            <div className="font-mono text-[13px] tracking-tight text-paper">
              CALI<span className="text-accent">FLEX</span>
            </div>
            <div className="font-body text-sm tracking-[0.32em] text-dust mt-0.5">AI REP ARENA</div>
          </div>
        </div>

        {/* progress */}
        <div className="flex items-center gap-1.5 mb-8">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div className={cn("h-1.5", i <= step ? "bg-accent" : "bg-line")} />
              <div className={cn("mt-1.5 font-body text-xs tracking-[0.18em]", i === step ? "text-accent" : "text-dust")}>{s}</div>
            </div>
          ))}
        </div>

        <div className="flex-1">
          {/* ============ STEP 0 — identity ============ */}
          {step === 0 && (
            <div className="rise">
              <h1 className="font-mono text-[22px] leading-[1.5] text-paper mb-3">
                WELCOME TO THE <span className="text-accent">ARENA.</span>
              </h1>
              <Prompt className="mb-1">Private by design · Open source · Built for your progress</Prompt>
              <Prompt className="mb-8">No account needed. Your data stays on this device.</Prompt>

              {/* avatar — minimal */}
              <div className="flex items-center gap-4 mb-7">
                <button
                  onClick={() => document.getElementById("ob-av")?.click()}
                  className="px-btn w-16 h-16 grid place-items-center bg-panel border-2 border-line2 shrink-0 overflow-hidden hover:border-accent transition-colors"
                  aria-label="Add photo"
                >
                  {avatar ? <img src={avatar} alt="" className="w-full h-full object-cover pixelated" /> : <Camera className="w-5 h-5 text-dust" />}
                </button>
                <input id="ob-av" type="file" accept="image/*" hidden onChange={(e) => onAvatar(e.target.files?.[0])} />
                <div className="font-body text-base text-dust leading-snug">
                  Profile photo · Optional
                  <br />
                  <span className="text-dust/60">Stored on this device</span>
                </div>
              </div>

              {/* name — minimal cool input */}
              <Tag className="mb-2">Display name</Tag>
              <div className={box}>
                <span className="font-body text-2xl text-accent">▌</span>
                <input
                  className={line}
                  value={name}
                  autoFocus
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  maxLength={30}
                />
              </div>

              {sugg.length > 0 && (
                <div className="mt-6">
                  <Tag className="mb-2.5">
                    <Sparkles className="w-3 h-3 text-accent" /> Suggested handles
                  </Tag>
                  <div className="flex flex-wrap gap-1.5">
                    {sugg.map((h) => (
                      <button
                        key={h}
                        onClick={() => {
                          setHandle(h);
                          setHandleTouched(true);
                        }}
                        className={cn(
                          "px-btn font-body text-base px-2.5 py-1 border",
                          handle === h ? "bg-accent text-onaccent border-accent" : "border-line2 text-dust hover:text-paper hover:border-accent",
                        )}
                      >
                        @{h}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============ STEP 1 — username ============ */}
          {step === 1 && (
            <div className="rise">
              <h1 className="font-mono text-[22px] leading-[1.5] text-paper mb-3">
                PICK YOUR <span className="text-accent">HANDLE.</span>
              </h1>
              <Prompt className="mb-8">Choose a short, memorable username for your profile.</Prompt>

              <div className="flex items-center gap-4 mb-2">
                <span className="text-accent shrink-0">
                  <InstagramGlyph size={30} />
                </span>
                <div className={cn(box, "flex-1")}>
                  <span className="font-body text-2xl text-accent">@</span>
                  <input
                    className={line}
                    value={handle}
                    autoFocus
                    onChange={(e) => {
                      setHandleTouched(true);
                      setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ""));
                    }}
                    placeholder={suggestHandles(name)[0] ?? "yourname"}
                    maxLength={20}
                  />
                  {hOk && <Check className="w-4 h-4 text-mint shrink-0" />}
                </div>
              </div>
              <Prompt className="mb-6">3–20 chars · a–z 0–9 . _</Prompt>

              {handleTouched && !hOk && <Prompt className="mb-4 text-blood">This username isn't valid yet.</Prompt>}

              {sugg.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {sugg.map((h) => (
                    <button
                      key={h}
                      onClick={() => setHandle(h)}
                      className={cn(
                        "px-btn font-body text-base px-2.5 py-1 border",
                        handle === h ? "bg-accent text-onaccent border-accent" : "border-line2 text-dust hover:text-paper hover:border-accent",
                      )}
                    >
                      @{h}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ============ STEP 2 — UPI ============ */}
          {step === 2 && (
            <div className="rise">
              <h1 className="font-mono text-[22px] leading-[1.5] text-paper mb-3">
                CONNECT <span className="text-accent">UPI.</span>
              </h1>
              <Prompt className="mb-8">Optional. Used only for sponsor rewards and never shown publicly.</Prompt>

              <div className="flex items-center gap-4 mb-2">
                <span className="text-accent shrink-0">
                  <UpiGlyph size={22} />
                </span>
                <div className={cn(box, "flex-1")}>
                  <input
                    className={line}
                    value={upi}
                    autoFocus
                    onChange={(e) => setUpi(e.target.value.trim())}
                    placeholder="yourname@okaxis"
                    maxLength={60}
                  />
                  {uOk && <Check className="w-4 h-4 text-mint shrink-0" />}
                </div>
              </div>
              <Prompt className="mb-6">e.g. kunal@ybl · kunal@paytm</Prompt>

              {upi.length > 3 && !uOk && <Prompt className="mb-4 text-blood">Enter a valid UPI ID, such as name@bank.</Prompt>}

              <div className="border-t border-line pt-4 mt-2">
                <Prompt>CaliFlex is free to use. There are no paid contests.</Prompt>
                <Prompt>Your UPI ID is only used to send rewards to you.</Prompt>
              </div>
            </div>
          )}

          {/* ============ STEP 3 — location ============ */}
          {step === 3 && (
            <div className="rise">
              <h1 className="font-mono text-[22px] leading-[1.5] text-paper mb-3">
                WHERE YOU <span className="text-accent">TRAIN.</span>
              </h1>
              <Prompt className="mb-8">Your city helps personalize local challenges and leaderboards.</Prompt>

              <div className="space-y-6">
                <div>
                  <Tag className="mb-2">
                    <MapPin className="w-3 h-3 text-accent" /> city
                  </Tag>
                  <div className={box}>
                    <input className={line} value={city} autoFocus onChange={(e) => setCity(e.target.value)} placeholder="City" maxLength={40} />
                  </div>
                </div>
                <div>
                  <Tag className="mb-2">state</Tag>
                  <div className={box}>
                    <select
                      className="flex-1 bg-transparent font-body text-2xl text-paper outline-none appearance-none cursor-pointer"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                    >
                      <option value="" className="bg-panel">
                        Select a state
                      </option>
                      {INDIAN_STATES.map((s) => (
                        <option key={s} value={s} className="bg-panel">
                          {s}
                        </option>
                      ))}
                    </select>
                    <span className="text-accent font-body text-xl">▾</span>
                  </div>
                </div>
              </div>

              {/* summary */}
              <div className="mt-8 border-t border-line pt-4 space-y-1">
                <Row k="NAME" v={name || "—"} />
                <Row k="HANDLE" v={"@" + (handle || "—")} ok={hOk} />
                <Row k="UPI" v={upi ? upi.replace(/^(..).+(@)/, "$1•••$2") : "—"} ok={uOk} />
                <Row k="CITY" v={city ? `${city}, ${stateName || "—"}` : "—"} ok={cOk} />
              </div>
            </div>
          )}
        </div>

        {/* skip for now — UPI step (step 2) only */}
        {step === 2 && (
          <button onClick={skip} className="mt-8 w-full text-center font-body text-base text-dust hover:text-accent tracking-[0.2em] px-btn transition-colors">
            SKIP FOR NOW →
          </button>
        )}

        {/* nav */}
        <div className="flex gap-2 mt-4">
          {step > 0 && (
            <Btn variant="ghost" onClick={back} className="!px-4">
              <ArrowLeft className="w-3.5 h-3.5" />
            </Btn>
          )}
          {step < 3 ? (
            <Btn full onClick={next} disabled={step === 0 ? !name.trim() : step === 1 ? !hOk : !uOk}>
              CONTINUE <ArrowRight className="w-3.5 h-3.5" />
            </Btn>
          ) : (
            <Btn full onClick={finish} disabled={!cOk}>
              <Check className="w-3.5 h-3.5" /> ENTER THE ARENA
            </Btn>
          )}
        </div>

        <div className="text-center font-body text-xs tracking-[0.3em] text-dust mt-5">MADE BY KUX.7X</div>
      </div>
    </div>
  );
}

function Row({ k, v, ok }: { k: string; v: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 font-body text-base">
      <span className="text-dust tracking-[0.14em]">{k}</span>
      <span className={cn("truncate", ok === false ? "text-blood" : "text-paper")}>{v}</span>
    </div>
  );
}
