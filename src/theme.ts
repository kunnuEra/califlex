// CaliFlex themes — "KUX PIXEL" set.
// WebKux Player ke pixel-art bootleg style se bilkul matched:
//   * black panel + ek loud accent
//   * Press Start 2P (display) + VT323 (body) pixel fonts
//   * clip-path se "stepped notches" (koi border-radius nahi)
//   * CRT scanlines + hard offset shadows
// Har theme sirf palette badalta hai — geometry/feel same rehti hai.

export type ThemeId = "kuxyellow" | "kuxblood" | "kuxmint" | "kuxice" | "kuxpaper" | "kuxamber";

export interface Theme {
  id: ThemeId;
  name: string;
  /** theme ke andar ka chhota tag (UI me badge ki tarah) */
  tag: string;
  font: string;
  mono: string;
  vars: Record<string, string>;
}

const PX = "'Press Start 2P', ui-monospace, monospace";
const VT = "'VT323', ui-monospace, monospace";

/** helper — default (WebKux Yellow) palette ka exact copy */
const base = {
  bg: "#070707",
  panel: "#101010",
  panel2: "#161616",
  line: "#292929",
  line2: "#3a3a3a",
  paper: "#f2eede",
  dust: "#98917a",
  blood: "#ff4d4d",
  mint: "#3ddc84",
};

export const THEMES: Theme[] = [
  {
    id: "kuxyellow",
    name: "KUX YELLOW",
    tag: "WEBKUX CLASSIC",
    font: PX,
    mono: VT,
    vars: {
      ...base,
      accent: "#ffd60a",
      accentHot: "#ffe14d",
      accentDim: "#8a7300",
      onaccent: "#070707",
      accent2: "#3ddc84",
      glow: "rgba(255,214,10,.35)",
    },
  },
  {
    id: "kuxblood",
    name: "KUX BLOOD",
    tag: "ARCADE RED",
    font: PX,
    mono: VT,
    vars: {
      ...base,
      accent: "#ff4d4d",
      accentHot: "#ff7a7a",
      accentDim: "#8a1f1f",
      onaccent: "#0a0000",
      accent2: "#ffd60a",
      glow: "rgba(255,77,77,.35)",
    },
  },
  {
    id: "kuxmint",
    name: "KUX MINT",
    tag: "TERMINAL GREEN",
    font: PX,
    mono: VT,
    vars: {
      ...base,
      bg: "#030805",
      panel: "#08120b",
      panel2: "#0d1a11",
      line: "#173322",
      line2: "#225033",
      dust: "#6f9b7d",
      accent: "#3ddc84",
      accentHot: "#7dffb4",
      accentDim: "#1c6b41",
      onaccent: "#030805",
      accent2: "#ffd60a",
      glow: "rgba(61,220,132,.35)",
    },
  },
  {
    id: "kuxice",
    name: "KUX ICE",
    tag: "COBALT BLUE",
    font: PX,
    mono: VT,
    vars: {
      ...base,
      bg: "#04070d",
      panel: "#0a1018",
      panel2: "#0f1725",
      line: "#1b2a44",
      line2: "#2a3f63",
      dust: "#7f92b0",
      accent: "#4da3ff",
      accentHot: "#8fc6ff",
      accentDim: "#1d4b80",
      onaccent: "#04070d",
      accent2: "#ffd60a",
      glow: "rgba(77,163,255,.35)",
    },
  },
  {
    id: "kuxpaper",
    name: "KUX PAPER",
    tag: "LIGHT INVERSE",
    font: PX,
    mono: VT,
    vars: {
      bg: "#f2eede",
      panel: "#e6e1cd",
      panel2: "#dcd6bf",
      line: "#c3bb9e",
      line2: "#a89f7f",
      paper: "#14120c",
      dust: "#6b6450",
      blood: "#c62828",
      mint: "#1b7a45",
      accent: "#14120c",
      accentHot: "#000000",
      accentDim: "#8a8368",
      onaccent: "#ffd60a",
      accent2: "#b3541e",
      glow: "rgba(20,18,12,.25)",
    },
  },
  {
    id: "kuxamber",
    name: "KUX AMBER",
    tag: "SINGLE-COLOUR CRT",
    font: PX,
    mono: VT,
    vars: {
      ...base,
      bg: "#0a0600",
      panel: "#140c00",
      panel2: "#1c1200",
      line: "#33200a",
      line2: "#4d3110",
      paper: "#ffb000",
      dust: "#8a6320",
      blood: "#ff6a2a",
      mint: "#ffb000",
      accent: "#ffb000",
      accentHot: "#ffd166",
      accentDim: "#6b4710",
      onaccent: "#0a0600",
      accent2: "#ffd166",
      glow: "rgba(255,176,0,.32)",
    },
  },
];

export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];

export function applyTheme(id: ThemeId, customAccent?: string) {
  const t = themeById(id);
  const root = document.documentElement;
  Object.entries(t.vars).forEach(([k, v]) => root.style.setProperty(`--${k}`, v));
  if (customAccent && /^#[0-9a-f]{6}$/i.test(customAccent)) {
    root.style.setProperty("--accent", customAccent);
    root.style.setProperty("--glow", `${customAccent}59`);
  }
  root.style.setProperty("--font", t.font);
  root.style.setProperty("--mono", t.mono);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t.vars.bg);
}
