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

import { getRelaySockets, joinRoom } from "trystero";
import type { MessageAction, Room } from "trystero";
import { isGroupRoomId, loadTurnConfig, turnIceServer } from "./chatConfig";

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

const RELAY_URLS = [
  "wss://relay.nostr.com",
  "wss://nostr.azzamo.net",
  "wss://bucket.coracle.social",
  "wss://nostr.hifish.org",
  "wss://relay.angor.io",
  "wss://relay.ditto.pub",
  "wss://nostr-01.yakihonne.com",
  "wss://relay.nostr.net",
  "wss://relay.primal.net",
  "wss://relay.snort.social",
  "wss://nos.lol",
  "wss://nostr.data.haus",
];

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun3.l.google.com:19302" },
  { urls: "stun:stun4.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.nextcloud.com:443" },
];

/**
 * Public TURN relays. Direct WebRTC works on most networks using STUN, but
 * carrier CGNAT / strict Wi-Fi often blocks peer-to-peer UDP — then these
 * relay the already DTLS-encrypted data channel so chat still connects.
 * UDP + TCP variants are included because some mobile networks block UDP.
 * A user-configured TURN server (Network Options) is added on top of these.
 */
const PUBLIC_TURN_SERVERS: RTCIceServer[] = [
  {
    urls: ["turn:turn.quickblox.com:3478?transport=udp", "turn:turn.quickblox.com:3478?transport=tcp"],
    username: "quickblox",
    credential: "baccb97ba2d92d71e26eb9886da5f1e0",
  },
  {
    urls: ["turn:crewlink.guus.info:3478?transport=udp", "turn:crewlink.guus.info:3478?transport=tcp"],
    username: "M9DRVaByiujoXeuYAAAG",
    credential: "TpHR9HQNZ8taxjb3",
  },
  {
    urls: ["turn:turn.bettercrewl.ink:3478?transport=udp", "turn:turn.bettercrewl.ink:3478?transport=tcp"],
    username: "M9DRVaByiujoXeuYAAAG",
    credential: "TpHR9HQNZ8taxjb3",
  },
];

export function relayStats() {
  try {
    const socks = Object.values(getRelaySockets());
    let open = 0;
    let connecting = 0;
    socks.forEach((ws) => {
      try {
        if (ws.readyState === WebSocket.OPEN) open++;
        else if (ws.readyState === WebSocket.CONNECTING) connecting++;
      } catch {
        /* ignore */
      }
    });
    return { open, connecting, total: socks.length };
  } catch {
    return { open: 0, connecting: 0, total: 0 };
  }
}

class P2P {
  private room: Room | null = null;
  private action: MessageAction | null = null;
  private peers = new Map<string, PeerInfo>();
  private transports = new Map<string, Set<string>>();
  private friendByTransport = new Map<string, string>();
  private subs = new Set<Sub>();
  private joinGen = 0;
  private myHello: Omit<PeerInfo, "since"> | null = null;
  private statusDetail = "";
  status: Status = "idle";
  roomCode = "";

  /** ek component ke liye events suno — unsubscribe wapas kar do */
  subscribe(s: Sub) {
    this.subs.add(s);
    s.onStatus?.(this.status, this.statusDetail);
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
    this.statusDetail = d ?? "";
    this.subs.forEach((x) => x.onStatus?.(s, this.statusDetail));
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
    rememberRoom(c);
    this.setStatus("waiting");

    let room: Room;
    try {
      const turn = turnIceServer(loadTurnConfig());
      const iceServers = turn
        ? [...ICE_SERVERS, ...PUBLIC_TURN_SERVERS, turn]
        : [...ICE_SERVERS, ...PUBLIC_TURN_SERVERS];
      room = joinRoom(
        {
          appId: APP_ID,
          password: `califlex:${c}`,
          relayConfig: { urls: RELAY_URLS, redundancy: RELAY_URLS.length, warnOnRelayFailure: false },
          rtcConfig: { iceServers },
        },
        `cf-${c}`,
      );
    } catch (e) {
      this.setStatus("error", `join-failed: ${e instanceof Error ? e.message : "Could not start P2P"}`);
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
        // Transport peerId Trystero ka ephemeral id hai; hello.id hamara
        // stable deviceId hai. Friends/chats ko stable id se key karo taaki
        // app restart/reconnect ke baad bhi wahi chat + friend rahe.
        const friendId = w.id || peerId;
        const prev = this.peers.get(friendId);
        this.friendByTransport.set(peerId, friendId);
        let set = this.transports.get(friendId);
        if (!set) {
          set = new Set();
          this.transports.set(friendId, set);
        }
        set.add(peerId);
        this.peers.set(friendId, {
          id: friendId,
          name: w.name || "Athlete",
          handle: w.handle || "athlete",
          city: w.city,
          state: w.state,
          xp: w.xp,
          since: prev?.since ?? Date.now(),
        });
        this.emitPeers();
        if (this.roomCode) rememberRoom(this.roomCode);
        if (this.status !== "online") this.setStatus("online");
        if (!prev) this.emitWire({ ...w, id: friendId }, friendId);
        return;
      }
      const fromId = this.friendByTransport.get(peerId) ?? peerId;
      this.emitWire(w, fromId);
    });

    room.onPeerJoin(({ peerId }) => {
      if (gen !== this.joinGen) return;
      if (this.status !== "online") this.setStatus("connecting", "Peer found — finalizing direct connection…");
      this.sendHelloTo(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      if (gen !== this.joinGen) return;
      const friendId = this.friendByTransport.get(peerId);
      this.friendByTransport.delete(peerId);
      if (friendId) {
        const set = this.transports.get(friendId);
        set?.delete(peerId);
        if (set && set.size > 0) return;
        this.transports.delete(friendId);
        this.peers.delete(friendId);
      }
      this.emitPeers();
      if (this.peers.size === 0 && this.room === room) this.setStatus("waiting");
    });

    room.onError((err) => {
      if (gen !== this.joinGen) return;
      this.setStatus("error", `${err.code}: ${err.message}`);
    });

    try {
      await room.ready;
      if (gen !== this.joinGen) return;
      if (this.status === "waiting") this.setStatus("connecting");
    } catch (e) {
      if (gen === this.joinGen) {
        this.setStatus("error", `ready-failed: ${e instanceof Error ? e.message : "Could not join room"}`);
      }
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
    if (w.t === "chat" && w.to && w.to !== "global" && !isGroupRoomId(w.to)) {
      const targets = this.transports.get(w.to);
      if (!targets || targets.size === 0) return false;
      let sent = false;
      targets.forEach((peerId) => {
        if (this.sendWire(w, peerId)) sent = true;
      });
      return sent;
    }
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
    this.transports.clear();
    this.friendByTransport.clear();
    this.setStatus("idle");
    this.emitPeers();
  }
}

const LAST_ROOM_KEY = "califlex.lastRoom";

export function savedRoomCode() {
  try {
    const c = localStorage.getItem(LAST_ROOM_KEY) ?? "";
    return CODE_RE.test(c) ? c : "";
  } catch {
    return "";
  }
}

export function rememberRoom(code: string) {
  try {
    if (CODE_RE.test(code)) localStorage.setItem(LAST_ROOM_KEY, code);
  } catch {
    /* ignore */
  }
}

export function clearSavedRoomCode() {
  try {
    localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    /* ignore */
  }
}

export { groupRoomId, isGroupRoomId, loadTurnConfig, saveTurnConfig } from "./chatConfig";

export const net = new P2P();

/** Device ka stable id (is phone ke liye) */
let myId = localStorage.getItem("califlex.peerId");
if (!myId) {
  myId = Math.random().toString(36).slice(2, 10);
  localStorage.setItem("califlex.peerId", myId);
}
export const deviceId = myId;
