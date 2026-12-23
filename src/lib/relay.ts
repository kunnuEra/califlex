/* ===========================================================================
   Relay client — GLOBAL room ke liye.
   `scripts/relay.mjs` se baat karta hai jo teri LOCAL network pe chalta hai.
   Cloud zero: URL tu khud daalata hai (ws://192.168.x.x:8787), message sirf
   usi LAN se guzarta hai aur relay memory me rakhta hai.
   ========================================================================= */

export interface RelayMsg {
  t: "chat" | "joined" | "left" | "presence" | "typing" | "signal";
  id?: string;
  from?: string;
  name?: string;
  text?: string;
  img?: string;
  at?: number;
  total?: number;
  peers?: string[];
  on?: boolean;
  code?: string;
  kind?: string;
}

type Sub = (m: RelayMsg) => void;

const URL_KEY = "califlex.relayUrl";
const ROOM_KEY = "califlex.relayRoom";

class Relay {
  private ws: WebSocket | null = null;
  private subs = new Set<Sub>();
  state: "off" | "connecting" | "on" | "error" = "off";
  url = "";
  room = "global";
  name = "athlete";

  subscribe(s: Sub) {
    this.subs.add(s);
    return () => {
      this.subs.delete(s);
    };
  }

  private emit(m: RelayMsg) {
    this.subs.forEach((s) => s(m));
  }

  private set(s: typeof this.state) {
    this.state = s;
    this.emit({ t: "presence", peers: [] });
  }

  savedUrl() {
    return localStorage.getItem(URL_KEY) ?? "";
  }
  savedRoom() {
    return localStorage.getItem(ROOM_KEY) ?? "global";
  }

  connect(url: string, room = "global", name = "athlete") {
    this.disconnect();
    this.url = url.trim();
    this.room = room.trim() || "global";
    this.name = name;
    if (!this.url) return;
    localStorage.setItem(URL_KEY, this.url);
    localStorage.setItem(ROOM_KEY, this.room);
    this.set("connecting");
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => {
        this.set("on");
        ws.send(JSON.stringify({ t: "hello", room: this.room, name: this.name }));
      };
      ws.onmessage = (e) => {
        try {
          this.emit(JSON.parse(e.data) as RelayMsg);
        } catch {
          /* ignore */
        }
      };
      ws.onerror = () => this.set("error");
      ws.onclose = () => {
        if (this.ws === ws) this.set("off");
      };
    } catch {
      this.set("error");
    }
  }

  disconnect() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.set("off");
  }

  sendChat(text: string, img?: string) {
    if (this.ws?.readyState !== 1) return false;
    this.ws.send(JSON.stringify({ t: "chat", id: Math.random().toString(36).slice(2), from: this.name, text, img, at: Date.now() }));
    return true;
  }

  typing(on: boolean) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: "typing", from: this.name, on }));
  }

  get on() {
    return this.ws?.readyState === 1;
  }
}

export const relay = new Relay();

/* ---------------- 6-digit short-code pairing (backend-hidden) ----------------
   Lamba CF1 offer/answer code relay ke paas 10 minute ke liye store hota hai;
   user ko sirf 6-digit code + chhota QR dikhta hai. QR payload sirf code hai
   (CALIFLEX-PAIR:123456) — isliye QR modules bade/chunky aate hain. */

export interface PairEntry {
  offer: string;
  answer: string | null;
  expiresAt: number;
}

/** Secure random 6-digit code (rejection sampling, bias zero). */
export function randomPairCode(): string {
  const limit = 4294000000; // 4294 * 1e6
  const buf = new Uint32Array(1);
  for (;;) {
    let n: number;
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(buf);
      n = buf[0];
    } else {
      n = Math.floor(Math.random() * 4294967296);
    }
    if (n < limit) return String(n % 1000000).padStart(6, "0");
  }
}

function pairBase(): string {
  const raw = (relay.url || relay.savedUrl()).trim();
  if (!raw) throw new Error("Connect Global Relay first — enter the PC ws://...:8787 URL in the box above and tap CONNECT");
  return raw.replace(/^ws:/i, "http:").replace(/^wss:/i, "https:").replace(/\/$/, "");
}

async function pairRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(pairBase() + path, init);
  } catch {
    throw new Error("Relay unreachable — is `node scripts/relay.mjs` running on the PC? Is the URL correct?");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : `Relay error ${res.status}`);
  return data;
}

/** Host: offer register karo. Code pehle se hai (409) to false — naya code banao. */
export async function relayCreatePair(code: string, offer: string): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch(pairBase() + "/pair/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, offer }),
    });
  } catch {
    throw new Error("Relay unreachable — is `node scripts/relay.mjs` running on the PC? Is the URL correct?");
  }
  if (res.status === 409) return false;
  if (!res.ok) throw new Error(`Relay error ${res.status}`);
  return true;
}

/** Guest: code se offer lao. Host: code se answer lao (answer null = wait). */
export async function relayGetPair(code: string): Promise<PairEntry> {
  return pairRequest<PairEntry>(`/pair/${encodeURIComponent(code.trim())}`);
}

/** Guest: answer register karo (host auto-pick karega). */
export async function relaySetAnswer(code: string, answer: string): Promise<void> {
  await pairRequest(`/pair/${encodeURIComponent(code.trim())}/answer`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ answer }),
  });
}
