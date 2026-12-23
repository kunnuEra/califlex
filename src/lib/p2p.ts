/* ===========================================================================
   CALIFLEX P2P — do phone ke beech direct connection, BINA PC/SERVER
   ---------------------------------------------------------------------------
   Trystero (MIT, dmotz/trystero) use hota hai:
     - Signaling public Nostr relays se hoti hai (koi PC/local server nahi)
     - Dono phones alag WiFi / mobile data pe ho — phir bhi connect
     - Connect hone ke baad data seedha phone-to-phone jaata hai (WebRTC
       DataChannel, DTLS end-to-end encrypted); relay ko data nahi milta
     - 6-digit room code hi room ka password hai (discovery encrypted)
   ========================================================================= */

import { joinRoom } from "trystero";
import type { MessageAction, Room } from "trystero";

export type Wire =
  | { t: "hello"; id: string; name: string; handle: string; city?: string; state?: string; xp?: number }
  | { t: "chat"; id: string; to: string; text?: string; img?: string; at: number }
  | { t: "typing"; to: string; on: boolean }
  | { t: "read"; to: string }
  | { t: "stat"; pushup: number; squat: number; steps: number; xp: number }
  | { t: "duel"; id: string; action: "offer" | "accept" | "reject" | "score" | "end"; metric?: string; goal?: number; score?: number };

export interface PeerInfo {
  id: string;
  name: string;
  handle: string;
  city?: string;
  state?: string;
  xp?: number;
  since: number;
}

type Status = "idle" | "waiting" | "connecting" | "online" | "error";

interface Handlers {
  onStatus?: (s: Status, detail?: string) => void;
  onPeers?: (p: PeerInfo[]) => void;
  onWire?: (w: Wire, from: string) => void;
}

/**
 * Kai components (Social + Arena) ek hi connection sunte hain,
 * isliye handlers ki jagah subscribers ka set use karte hain —
 * warna doosra component pehle wale ko overwrite kar deta.
 */
export type Sub = Partial<Handlers>;

const APP_ID = "califlex-p2p-v1";
const CODE_RE = /^\d{6}$/;

class P2P {
  private room: Room | null = null;
  private action: MessageAction | null = null;
  private peers = new Map<string, PeerInfo>();
  private subs = new Set<Sub>();
  private joinGen = 0;
  private myHello: Omit<PeerInfo, "since"> | null = null;
  status: Status = "idle";
  roomCode = "";

  /** ek component ke liye events suno — unsubscribe wapas kar do */
  subscribe(s: Sub) {
    this.subs.add(s);
    s.onStatus?.(this.status);
    s.onPeers?.([...this.peers.values()]);
    return () => {
      this.subs.delete(s);
    };
  }

  /** legacy single-handler API */
  setHandlers(h: Handlers) {
    return this.subscribe(h);
  }

  private setStatus(s: Status, d?: string) {
    this.status = s;
    this.subs.forEach((x) => x.onStatus?.(s, d));
  }

  private emitPeers() {
    const list = [...this.peers.values()];
    this.subs.forEach((x) => x.onPeers?.(list));
  }

  private emitWire(w: Wire, from: string) {
    this.subs.forEach((x) => x.onWire?.(w, from));
  }

  /**
   * 6-digit code se room join karo. Dono phones (host + guest) SAME code pe
   * connect karte hain — Trystero public relays se unhe mila deta hai.
   */
  async connect(code: string): Promise<void> {
    const c = code.trim();
    if (!CODE_RE.test(c)) throw new Error("Enter a valid 6-digit code");
    this.close();
    const gen = ++this.joinGen;
    this.roomCode = c;
    this.setStatus("waiting");

    let room: Room;
    try {
      room = joinRoom({ appId: APP_ID, password: `califlex:${c}`, relayConfig: { warnOnRelayFailure: false } }, `cf-${c}`);
    } catch (e) {
      this.setStatus("error", "relay failed");
      throw e instanceof Error ? e : new Error("Could not start P2P");
    }
    this.room = room;

    const action = room.makeAction("wire");
    this.action = action;

    action.onMessage((raw, ctx) => {
      if (gen !== this.joinGen) return;
      const w = raw as unknown as Wire;
      const peerId = ctx.peerId;
      if (w.t === "hello") {
        const prev = this.peers.get(peerId);
        this.peers.set(peerId, {
          id: peerId,
          name: w.name || "Athlete",
          handle: w.handle || "athlete",
          city: w.city,
          state: w.state,
          xp: w.xp,
          since: prev?.since ?? Date.now(),
        });
        this.emitPeers();
        if (this.status !== "online") this.setStatus("online");
        if (!prev) this.emitWire({ ...w, id: peerId }, peerId);
        return;
      }
      this.emitWire(w, peerId);
    });

    room.onPeerJoin(({ peerId }) => {
      if (gen !== this.joinGen) return;
      this.sendHelloTo(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      if (gen !== this.joinGen) return;
      this.peers.delete(peerId);
      this.emitPeers();
      if (this.peers.size === 0 && this.room === room) this.setStatus("waiting");
    });

    room.onError((err) => {
      if (gen !== this.joinGen) return;
      if (err.code === "relay-failed" || err.code === "identity-failed") this.setStatus("error", err.code);
    });

    try {
      await room.ready;
      if (gen !== this.joinGen) return;
      if (this.status === "waiting") this.setStatus("connecting");
    } catch (e) {
      if (gen === this.joinGen) this.setStatus("error", "relay failed");
      throw e instanceof Error ? e : new Error("Could not join room");
    }
  }

  private sendHelloTo(peerId?: string) {
    if (!this.myHello || !this.action) return;
    this.sendWire({ t: "hello", ...this.myHello }, peerId);
  }

  private sendWire(w: Wire, target?: string) {
    const action = this.action;
    if (!action) return false;
    const data = w as unknown as Parameters<typeof action.send>[0];
    try {
      if (target) void action.send(data, { target }).catch(() => {});
      else void action.send(data).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  /* ---------------- send ---------------- */
  send(w: Wire) {
    if (!this.action) return false;
    if (w.t === "chat" && w.to && w.to !== "global") return this.sendWire(w, w.to);
    return this.sendWire(w);
  }

  get online() {
    return this.peers.size > 0 && this.status === "online";
  }

  hello(info: Omit<PeerInfo, "since">) {
    this.myHello = info;
    this.sendWire({ t: "hello", ...info });
  }

  close() {
    this.joinGen++;
    const room = this.room;
    this.room = null;
    this.action = null;
    this.roomCode = "";
    if (room) {
      try {
        void room.leave().catch(() => {});
      } catch {
        /* ignore */
      }
    }
    this.peers.clear();
    this.setStatus("idle");
    this.emitPeers();
  }
}

export const net = new P2P();

/** Device ka stable id (is phone ke liye) */
let myId = localStorage.getItem("califlex.peerId");
if (!myId) {
  myId = Math.random().toString(36).slice(2, 10);
  localStorage.setItem("califlex.peerId", myId);
}
export const deviceId = myId;
