import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Hash, Image as ImageIcon, QrCode, ScanLine, Send, Trash2, UserPlus, Wifi, WifiOff, X } from "lucide-react";
import { Avatar, Btn, Label, Seg, ago, clock } from "../components/ui";
import { makeThemedQr } from "../lib/qr";
import {
  net,
  deviceId,
  relayStats,
  savedRoomCode,
  clearSavedRoomCode,
  groupRoomId,
  isGroupRoomId,
  loadTurnConfig,
  saveTurnConfig,
  type PeerInfo,
  type Wire,
} from "../lib/p2p";
import { randomPairCode } from "../lib/relay";
import { useStore, xpOf, uid, type ChatMsg } from "../store";
import { cn } from "../utils/cn";
import { compress, putImage } from "../lib/media";
import { sfxRecv, sfxSend } from "../lib/audio";
import { notify } from "../lib/notify";
import Profile from "./Profile";

export type SocialTab = "chats" | "profile";

export default function Social({ tab, setTab }: { tab: SocialTab; setTab: (t: SocialTab) => void }) {
  return (
    <div className="px-4 pb-32 pt-2">
      <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-dust">SOCIAL</div>
      <h1 className="font-mono text-[15px] leading-[1.6] tracking-tight mt-2 mb-4">
        YOUR <span className="text-accent">CREW.</span>
      </h1>
      <Seg<SocialTab>
        value={tab}
        onChange={setTab}
        options={[
          { id: "chats", label: "CHATS" },
          { id: "profile", label: "PROFILE" },
        ]}
      />
      <div className="mt-4">{tab === "chats" ? <Chats /> : <Profile />}</div>
    </div>
  );
}

/* ===========================================================================
   CHATS — real, P2P
   ========================================================================= */
function Chats() {
  const { s, set } = useStore();
  const [room, setRoom] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [status, setStatus] = useState<string>("idle");
  const [statusDetail, setStatusDetail] = useState("");
  const sRef = useRef(s);
  const liveIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    sRef.current = s;
  }, [s]);

  /* ---- network wiring (ek hi baar) ---- */
  useEffect(() => {
    const unsubscribe = net.setHandlers({
      onStatus: (st, d) => {
        setStatus(st);
        setStatusDetail(d ?? "");
      },
      onPeers: (p) => {
        setPeers(p);
        const liveIds = new Set(p.map((x) => x.id));
        const prevLive = liveIdsRef.current;
        liveIdsRef.current = liveIds;
        set((prev) => {
          const peers = { ...prev.peers };
          // jo pehle live tha aur ab nahi hai → offline lastSeen stamp
          Object.keys(peers).forEach((id) => {
            if (prevLive.has(id) && !liveIds.has(id)) peers[id] = { ...peers[id], lastSeen: Date.now() };
          });
          p.forEach(
            (x) =>
              (peers[x.id] = {
                id: x.id,
                name: x.name,
                handle: x.handle,
                city: x.city,
                connectedAt: peers[x.id]?.connectedAt ?? Date.now(),
                lastSeen: Date.now(),
              }),
          );
          return { ...prev, peers };
        });
      },
      onWire: (w: Wire, from: string) => {
        if (w.t === "hello") {
          sfxRecv();
          notify(`${w.name} connected`, `@${w.handle}${w.city ? " · " + w.city : ""}`, { kind: "chat" });
          return;
        }
        if (w.t !== "chat") return;
        const cur = sRef.current;
        // Trystero peerId hi sender ka id hai
        const fromId = from || (Object.keys(cur.peers).find((id) => id !== deviceId) ?? "peer");
        const room2 = w.to === "global" || isGroupRoomId(w.to) ? w.to : fromId;
        (async () => {
          let imgId: string | undefined;
          if (w.img) {
            try {
              const blob = await (await fetch(w.img)).blob();
              imgId = "img_" + uid();
              await putImage(imgId, blob);
            } catch {
              /* ignore */
            }
          }
          if (sRef.current.settings.sound) sfxRecv();
          notify(`${cur.peers[fromId]?.name ?? "Friend"}: ${w.text ? w.text.slice(0, 40) : "photo"}`, room2 === "global" ? "GLOBAL ROOM" : "DIRECT", { kind: "chat", system: cur.settings.notifySystem });
          set((prev) => addMsg(prev, room2, { id: w.id, room: room2, from: fromId, text: w.text, imgId, at: w.at, mine: false }));
        })();
      },
    });
    // hello bhejo
    const sendHello = () => {
      const p = sRef.current.profile;
      net.hello({ id: deviceId, name: p.name || "Athlete", handle: p.handle || "athlete", city: p.city, state: p.stateName, xp: xpOf(sRef.current) });
    };
    // app reopen / Social mount par pehle wale room me auto-reconnect karo
    // taaki friends wapas online ho jayein aur saved chats live ho sakein.
    if (net.status === "idle") {
      const code = savedRoomCode();
      if (code) void net.connect(code).catch(() => {});
    }
    const t = window.setInterval(sendHello, 4000);
    sendHello();
    return () => {
      window.clearInterval(t);
      unsubscribe();
    };
  }, [set]);

  if (room) return <Room id={room} peers={peers} back={() => setRoom(null)} />;

  const onlineIds = new Set(peers.map((p) => p.id));
  const groupChats = Object.keys(s.chats)
    .filter(isGroupRoomId)
    .sort((a, b) => ((s.chats[b] ?? []).at(-1)?.at ?? 0) - ((s.chats[a] ?? []).at(-1)?.at ?? 0));
  const currentCode = net.roomCode || savedRoomCode();
  const crewRoom = currentCode ? groupRoomId(currentCode) : (groupChats[0] ?? "");
  const rooms = Array.from(
    new Set([
      ...peers.map((p) => p.id),
      ...Object.keys(s.peers),
      ...Object.keys(s.chats).filter((id) => id !== "global" && !isGroupRoomId(id)),
    ]),
  ).sort((a, b) => {
    const aa = onlineIds.has(a) ? 1 : 0;
    const bb = onlineIds.has(b) ? 1 : 0;
    if (aa !== bb) return bb - aa;
    const am = (s.chats[a] ?? [])[(s.chats[a] ?? []).length - 1]?.at ?? 0;
    const bm = (s.chats[b] ?? [])[(s.chats[b] ?? []).length - 1]?.at ?? 0;
    return bm - am;
  });

  return (
    <>
      {crewRoom ? (
        <button onClick={() => setRoom(crewRoom)} className="card pixel-corners-sm p-3 mb-3 w-full flex items-center gap-2.5 text-left px-btn">
          <Hash className="w-4 h-4 text-accent shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-mono text-[8px] tracking-wider text-paper">
              CREW CHAT · {net.online ? `${peers.length + 1} ONLINE` : "OFFLINE"}
            </div>
            <div className="font-body text-base text-dust leading-snug">
              Share one QR code with your crew to bring everyone into the same group chat.
            </div>
          </div>
          <span className="font-mono text-[7px] text-accent border-2 border-accent px-2 py-1 shrink-0">OPEN</span>
        </button>
      ) : (
        <div className="card pixel-corners-sm p-3 mb-3 flex items-center gap-2.5">
          <Hash className="w-4 h-4 text-dust shrink-0" />
          <div className="font-body text-base text-dust">Host a room or join a friend's room to start a group chat.</div>
        </div>
      )}
      <Connect status={status} statusDetail={statusDetail} peers={peers} />

      <Label right={<span className="font-mono text-[7.5px] text-dust">{peers.length} ONLINE{rooms.length ? ` · ${rooms.length} FRIENDS` : ""}</span>}>ROOMS</Label>
      <div className="card pixel divide-y-2 divide-line">
        {rooms.map((id) => {
          const msgs = s.chats[id] ?? [];
          const last = msgs[msgs.length - 1];
          const p = peers.find((x) => x.id === id);
          const meta = s.peers[id];
          const online = !!p;
          const name = p?.name ?? meta?.name ?? "Friend";
          const lastSeen = p ? Date.now() : (meta?.lastSeen ?? 0);
          return (
            <button key={id} onClick={() => setRoom(id)} className="cv-auto w-full flex items-center gap-3 px-3.5 py-3 text-left px-btn">
              <div className="relative shrink-0">
                <Avatar name={name} size={44} ring={online ? "var(--mint)" : "var(--line2)"} />
                <span className={cn("absolute -bottom-0.5 -right-0.5 w-3 h-3 border-2 border-bg", online ? "bg-mint blink" : "bg-dust")} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between gap-2">
                  <span className="font-body text-lg text-paper truncate leading-tight">{name}</span>
                  {last && <span className="font-mono text-[7px] text-dust shrink-0">{ago(last.at)}</span>}
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className={cn("font-mono text-[7px] tracking-wider shrink-0", online ? "text-mint" : "text-dust")}>
                    {online ? "ONLINE" : lastSeen ? `OFFLINE · ${ago(lastSeen)}` : "OFFLINE"}
                  </span>
                  <span className="font-body text-base text-dust truncate leading-tight">
                    {last ? `${last.mine ? "YOU: " : ""}${last.text ?? (last.imgId ? "PHOTO" : "")}` : online ? "Say something…" : "Chat saved"}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
        {rooms.length === 0 && (
          <div className="p-3.5 font-body text-base text-dust">
            No friends yet. Host a room or join a friend's room to start chatting. Saved conversations stay here when friends are offline.
          </div>
        )}
      </div>

      <div className="mt-3 pixel-corners bg-panel border-2 border-line p-3 flex items-start gap-2.5">
        <WifiOff className="w-4 h-4 text-accent shrink-0 mt-0.5" />
        <span className="font-body text-base text-dust leading-snug">
          <b className="text-paper">Your chats, your devices:</b> Messages travel directly between devices over WebRTC and are protected by end-to-end encryption. They are not stored on a server. Your chat history and photos stay on this device, so you can read past conversations while a friend is offline. New messages arrive when both of you are online.
        </span>
      </div>
    </>
  );
}

function addMsg(prev: ReturnType<typeof useStore>["s"], room: string, m: ChatMsg) {
  const list = [...(prev.chats[room] ?? []), m].slice(-300);
  return { ...prev, chats: { ...prev.chats, [room]: list } };
}

/* ======================= Connect (host / join) ======================= */
/* Trystero P2P: dono phones ek hi 6-digit code pe join karte hain.
   Koi PC/server nahi — public signaling relays, phir direct phone-to-phone. */
function p2pErrorText(detail: string) {
  const code = detail.split(":")[0];
  const map: Record<string, string> = {
    "relay-failed": "Signaling relays not reachable. Check internet and retry.",
    "identity-failed": "Secure identity failed. Retry.",
    "peer-connect-failed": "Your friend was found, but a direct connection could not be established. Try the same Wi-Fi or a hotspot. If you're on different networks, configure a TURN relay on both phones and try again.",
    "decrypt-failed": "Room code mismatch. Enter the same code on both phones.",
    "handshake-failed": "Secure handshake failed. Enter the same code on both phones and retry.",
    "room-full": "Room is full. Create a new code.",
    "banned": "This device was blocked from the room.",
    "peer-error": "Connection error with peer. Retry.",
    "plugin-failed": "P2P plugin failed to load. Retry.",
    "ready-failed": "Could not join room. Check internet and retry.",
    "join-failed": "Could not start P2P. Check internet and retry.",
  };
  return map[code] ?? "Connection failed. Check internet and retry.";
}

function Connect({
  status,
  statusDetail,
  peers,
}: {
  status: string;
  statusDetail: string;
  peers: PeerInfo[];
}) {
  const [mode, setMode] = useState<null | "host" | "join">(null);
  const [relays, setRelays] = useState({ open: 0, connecting: 0, total: 0 });
  const [qr, setQr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinStarted, setJoinStarted] = useState(false);
  const [scanning, setScanning] = useState(false);
  const scanVideoRef = useRef<HTMLVideoElement>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [showTurnSettings, setShowTurnSettings] = useState(false);
  const [turnConfig, setTurnConfig] = useState(loadTurnConfig);

  const online = status === "online";

  const stopScan = () => {
    window.clearInterval(scanTimerRef.current);
    scanStreamRef.current?.getTracks().forEach((t) => t.stop());
    scanStreamRef.current = null;
    setScanning(false);
  };

  useEffect(() => () => stopScan(), []);

  useEffect(() => {
    if (status === "idle" || status === "online") return;
    const update = () => setRelays(relayStats());
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const startScan = async () => {
    setErr("");
    const BD = (
      window as unknown as {
        BarcodeDetector?: new (o: { formats: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (!BD) {
      setErr("QR scanning is not supported in this browser. Enter the 6-digit code instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      scanStreamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(async () => {
        const v = scanVideoRef.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play().catch(() => {});
        const detector = new BD({ formats: ["qr_code"] });
        scanTimerRef.current = window.setInterval(async () => {
          try {
            const codes = await detector.detect(v);
            const raw = codes[0]?.rawValue ?? "";
            const m = raw.match(/\d{6}/);
            if (m) {
              setJoinCode(m[0]);
              stopScan();
            }
          } catch {
            /* frame skip */
          }
        }, 350);
      });
    } catch {
      setErr("Camera access is blocked. Allow camera permission, then try scanning again.");
    }
  };

  const reset = () => {
    stopScan();
    net.close();
    setMode(null);
    setPairCode("");
    setQr("");
    setJoinCode("");
    setJoinStarted(false);
    setErr("");
    setBusy(false);
  };

  const hostStart = async () => {
    setErr("");
    setBusy(true);
    try {
      const code = randomPairCode();
      await net.connect(code);
      setPairCode(code);
      setQr(await makeThemedQr(`CALIFLEX-PAIR:${code}`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not create room");
    }
    setBusy(false);
  };

  const joinStart = async () => {
    setErr("");
    setBusy(true);
    try {
      await net.connect(joinCode.trim());
      setJoinStarted(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not join room");
    }
    setBusy(false);
  };

  const retry = async () => {
    const code = mode === "host" ? pairCode : mode === "join" ? joinCode.trim() : net.roomCode || savedRoomCode();
    if (!code) return;
    setErr("");
    setBusy(true);
    try {
      await net.connect(code);
      if (mode === "join") setJoinStarted(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not reconnect");
    } finally {
      setBusy(false);
    }
  };

  const saveNetworkSettings = () => {
    try {
      saveTurnConfig(turnConfig);
      setTurnConfig(loadTurnConfig());
      setErr("");
      notify(      "TURN settings saved", "Reconnect both phones to apply them.", { kind: "info" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Invalid TURN settings");
    }
  };

  if (online) {
    return (
      <div className="card pixel-corners-sm p-3 mb-4 flex items-center gap-3 border-mint">
        <span className="w-2.5 h-2.5 bg-mint blink shrink-0" />
        <span className="font-mono text-[9px] text-mint tracking-wider">P2P CONNECTED · {peers.length} PEER</span>
        <button
          onClick={() => {
            // explicit disconnect = auto-reconnect band; friend/chats saved rahenge
            clearSavedRoomCode();
            net.close();
            setMode(null);
            setPairCode("");
            setQr("");
            setJoinCode("");
            setJoinStarted(false);
          }}
          className="ml-auto px-btn font-mono text-[8px] text-blood border-2 border-blood px-2 py-1"
        >
          DISCONNECT
        </button>
      </div>
    );
  }

  return (
    <div className="card pixel p-4 mb-4">
      <div className="flex items-center gap-2 mb-3">
        <Wifi className="w-4 h-4 text-accent" />
        <span className="font-mono text-[9px] tracking-wider text-paper">CONNECT A FRIEND</span>
        <span className="ml-auto font-mono text-[7.5px] text-dust uppercase">{status}</span>
      </div>

      {!mode && (
        <div className="grid grid-cols-2 gap-2">
          <Btn full onClick={() => setMode("host")}>
            <QrCode className="w-3.5 h-3.5" /> HOST
          </Btn>
          <Btn variant="ghost" full onClick={() => setMode("join")}>
            <UserPlus className="w-3.5 h-3.5" /> JOIN
          </Btn>
        </div>
      )}

      {mode === "host" && !pairCode && (
        <div className="mt-1">
          <p className="font-body text-base text-dust mb-3 leading-snug">
            Create a code, then show the QR to your friend. Works on different Wi-Fi or mobile data — both phones just need internet.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Btn full onClick={hostStart} disabled={busy}>
              {busy ? "CREATING…" : "CREATE QR CODE"}
            </Btn>
            <Btn variant="ghost" full onClick={reset} disabled={busy}>
              <X className="w-3 h-3" /> CANCEL
            </Btn>
          </div>
        </div>
      )}

      {mode === "host" && pairCode && (
        <div className="mt-1 text-center">
          <div className="font-mono text-[8px] tracking-wider text-accent mb-2">SHARE THIS QR WITH YOUR CREW</div>
          {qr && <img src={qr} alt="pair QR code" className="w-56 h-56 mx-auto mb-3 border-2 border-line" />}
          <div className="font-mono text-[8px] tracking-wider text-dust mb-1">6-DIGIT PAIR CODE</div>
          <div className="font-mono text-4xl tracking-[0.35em] text-paper mb-2">{pairCode}</div>
          <p className="font-body text-base text-dust leading-snug mb-3">
            {status === "error"
              ? "Connection problem — see error below."
              : status === "connecting"
                ? "Connecting… keep this screen open."
                : "Waiting for someone to join. Keep this screen open."}
          </p>
          <Btn variant="ghost" full onClick={reset}>
            <X className="w-3 h-3" /> CANCEL
          </Btn>
        </div>
      )}

      {mode === "join" && !joinStarted && (
        <div className="mt-1">
          <p className="font-body text-base text-dust mb-3 leading-snug">
            Scan your friend's QR or enter the 6-digit code. Works on different Wi-Fi or mobile data — both phones just need internet.
          </p>
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="123456"
            className="pixel-corners-sm w-full bg-panel2 border-2 border-line2 p-3 font-mono text-2xl tracking-[0.4em] text-center text-paper mb-2 focus:border-accent"
          />
          {scanning ? (
            <div className="mb-2">
              <video ref={scanVideoRef} playsInline muted className="w-full h-44 object-cover border-2 border-line mb-2" />
              <Btn variant="ghost" full onClick={stopScan}>
                CANCEL SCAN
              </Btn>
            </div>
          ) : (
            <div className="mb-2">
              <Btn variant="soft" full onClick={startScan}>
                <ScanLine className="w-3.5 h-3.5" /> SCAN QR
              </Btn>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Btn full onClick={joinStart} disabled={busy || joinCode.trim().length < 6}>
              {busy ? "CONNECTING…" : "JOIN"}
            </Btn>
            <Btn variant="ghost" full onClick={reset} disabled={busy}>
              <X className="w-3 h-3" /> CANCEL
            </Btn>
          </div>
        </div>
      )}

      {mode === "join" && joinStarted && (
        <div className="mt-1 text-center">
          <div className="font-mono text-lg tracking-[0.35em] text-paper mb-2">{joinCode}</div>
          <p className="font-body text-lg text-paper leading-snug mb-3">
            {status === "error" ? "Connection failed — see error below." : "Connecting…"}
            <br />
            <span className="text-dust">Keep both apps open. They will connect as soon as the other person joins.</span>
          </p>
          <Btn variant="ghost" full onClick={reset}>
            <X className="w-3 h-3" /> CANCEL
          </Btn>
        </div>
      )}

      {status === "error" && (
        <div className="mt-3 p-2.5 border-2 border-blood/60 bg-blood/10 font-body text-base text-blood leading-snug">
          <b>{p2pErrorText(statusDetail)}</b>
          {statusDetail && <div className="font-mono text-[7.5px] text-dust mt-1 break-words">{statusDetail}</div>}
          <Btn variant="ghost" className="mt-2" onClick={retry} disabled={busy}>
            {busy ? "RETRYING…" : "RETRY SAME ROOM"}
          </Btn>
        </div>
      )}

      {status === "connecting" && statusDetail && (
        <div className="mt-2 font-mono text-[8px] text-dust text-center break-words">{statusDetail}</div>
      )}

      {err && <div className="mt-3 font-body text-base text-blood">{err}</div>}

      {status !== "idle" && status !== "online" && (
        <div className="mt-3 flex items-center justify-center gap-2 font-mono text-[7.5px] tracking-wider text-dust">
          <span className={cn("w-1.5 h-1.5", relays.open > 0 ? "bg-mint" : "bg-blood")} />
          RELAYS {relays.open}/{relays.total} ONLINE{relays.connecting ? ` · ${relays.connecting} CONNECTING` : ""}
        </div>
      )}

      <div className="mt-3 pt-3 border-t-2 border-line font-body text-base text-dust leading-snug">
        <b className="text-paper">Tip:</b> Share the same QR code with everyone in your group. Connections depend on the network; a TURN relay can help on networks that block direct connections.
      </div>
      <button onClick={() => setShowTurnSettings((v) => !v)} className="mt-3 w-full text-left font-mono text-[8px] tracking-wider text-accent">
        {showTurnSettings ? "HIDE" : "NETWORK OPTIONS · TURN RELAY"}
      </button>
      {showTurnSettings && (
        <div className="mt-2 space-y-2 border-t-2 border-line pt-3">
          <p className="font-body text-base text-dust leading-snug">
            If someone is found but the direct connection fails, enter your TURN provider's URLs and credentials here. These settings are saved on this device; each phone in the room needs its own TURN configuration.
          </p>
          <input
            value={turnConfig.urls}
            onChange={(e) => setTurnConfig((v) => ({ ...v, urls: e.target.value }))}
            placeholder="turn:server:3478?transport=udp, turns:server:5349"
            className="w-full bg-panel2 border-2 border-line2 p-2 font-mono text-[8px] text-paper"
            aria-label="TURN server URLs"
          />
          <input
            value={turnConfig.username}
            onChange={(e) => setTurnConfig((v) => ({ ...v, username: e.target.value }))}
            placeholder="TURN username"
            className="w-full bg-panel2 border-2 border-line2 p-2 font-mono text-[8px] text-paper"
            aria-label="TURN username"
          />
          <input
            value={turnConfig.credential}
            onChange={(e) => setTurnConfig((v) => ({ ...v, credential: e.target.value }))}
            placeholder="TURN credential"
            type="password"
            className="w-full bg-panel2 border-2 border-line2 p-2 font-mono text-[8px] text-paper"
            aria-label="TURN credential"
          />
          <div className="flex gap-2">
            <Btn full onClick={saveNetworkSettings}>SAVE TURN</Btn>
            <Btn variant="ghost" full onClick={() => { setTurnConfig({ urls: "", username: "", credential: "" }); saveTurnConfig({ urls: "", username: "", credential: "" }); }}>
              CLEAR
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== Room ============================== */
function Room({ id, peers, back }: { id: string; peers: PeerInfo[]; back: () => void }) {
  const { s, set } = useStore();
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const msgs = s.chats[id] ?? [];
  const p = peers.find((x) => x.id === id);
  const meta = s.peers[id];
  const isGlobal = id === "global";
  const isGroup = isGroupRoomId(id);
  const online = isGlobal ? net.online : isGroup ? net.online && groupRoomId(net.roomCode) === id : !!p;
  const name = isGlobal ? "CALIFLEX GLOBAL" : isGroup ? `CREW · ${id.slice("group:".length)}` : (p?.name ?? meta?.name ?? "Friend");
  const handle = p?.handle ?? meta?.handle ?? "?";

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  const send = async (t = text) => {
    const clean = t.trim();
    if (!clean || !online) return;
    const m: ChatMsg = { id: uid(), room: id, from: deviceId, text: clean, at: Date.now(), mine: true };
    set((prev) => addMsg(prev, id, m));
    net.send({ t: "chat", id: m.id, to: id, text: clean, at: m.at });
    if (s.settings.sound) sfxSend();
    setText("");
  };

  const sendPhoto = async (f?: File) => {
    if (!f || !online) return;
    try {
      const blob = await compress(f);
      const imgId = "img_" + uid();
      await putImage(imgId, blob);
      const dataUrl = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.readAsDataURL(blob);
      });
      const m: ChatMsg = { id: uid(), room: id, from: deviceId, imgId, at: Date.now(), mine: true };
      set((prev) => addMsg(prev, id, m));
      net.send({ t: "chat", id: m.id, to: id, img: dataUrl, at: m.at });
      if (s.settings.sound) sfxSend();
    } catch {
      notify("Couldn't send the photo", "Try a smaller image", { kind: "warn" });
    }
  };

  const clearRoom = () => {
    set((prev) => ({ ...prev, chats: { ...prev.chats, [id]: [] } }));
  };

  return (
    <div className="card pixel flex flex-col h-[calc(100dvh-250px)] min-h-[440px] overflow-hidden">
      <div className="flex items-center gap-3 px-3 py-2.5 border-b-2 border-line shrink-0">
        <button onClick={back} className="px-btn -ml-1 p-1 text-dust hover:text-accent" aria-label="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        {isGlobal || isGroup ? <Hash className="w-5 h-5 text-accent shrink-0" /> : <Avatar name={name} size={34} ring={online ? "var(--mint)" : "var(--line2)"} />}
        <div className="flex-1 min-w-0">
          <div className="font-body text-lg text-paper truncate leading-tight">{name}</div>
          <div className="font-mono text-[7px] text-dust truncate">
            {isGlobal ? "SAB CONNECTED PEERS KO JAYEGA" : isGroup ? `${peers.length + 1} MEMBERS · ${online ? "ONLINE · P2P MESH" : "OFFLINE"}` : `@${handle} · ${online ? "ONLINE · DIRECT P2P" : "OFFLINE"}`}
          </div>
        </div>
        <button onClick={clearRoom} className="px-btn text-dust hover:text-blood p-1" aria-label="Clear">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto noscroll px-3 py-3 space-y-2">
        {!online && !isGlobal && (
          <div className="pixel-corners-sm bg-panel2 border-2 border-line p-2.5 font-body text-base text-dust text-center leading-snug">
            This friend is <b className="text-paper">offline</b>. Your chat history is saved on this device. New messages can be sent when you are both online.
          </div>
        )}
        {msgs.length === 0 && <div className="text-center font-body text-lg text-dust py-10">Empty room. Send the first message.</div>}
        {msgs.map((m) => (
          <Bubble key={m.id} m={m} isGroup={isGroup || isGlobal} peer={peers.find((x) => x.id === m.from)} />
        ))}
        {typing && <div className="font-mono text-[8px] text-dust blink">TYPING…</div>}
        <div ref={end} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex gap-2 p-3 shrink-0"
      >
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => sendPhoto(e.target.files?.[0])} />
        <button
          type="button"
          disabled={!online}
          onClick={() => file.current?.click()}
          className="px-btn pixel-corners-sm bg-panel2 border-2 border-line2 px-3 text-dust hover:text-accent shrink-0 disabled:opacity-40"
          aria-label="Send photo"
        >
          <ImageIcon className="w-4 h-4" />
        </button>
        <input
          value={text}
          disabled={!online}
          onChange={(e) => {
            setText(e.target.value);
            setTyping(true);
            window.setTimeout(() => setTyping(false), 1200);
          }}
          placeholder={online ? "Write a message…" : "Friend is offline"}
          className="pixel-corners-sm flex-1 bg-panel2 border-2 border-line2 px-3 py-2.5 font-body text-lg text-paper placeholder:text-dust/60 caret-accent focus:border-accent min-w-0 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!online || !text.trim()}
          className="px-btn pixel-corners-sm bg-accent text-onaccent px-3.5 grid place-items-center shrink-0 disabled:opacity-40"
          aria-label="Send"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

function Bubble({ m, isGroup, peer }: { m: ChatMsg; isGroup: boolean; peer?: PeerInfo }) {
  const mine = !!m.mine;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let ok = true;
    if (m.imgId) import("../lib/media").then((mm) => mm.imageUrl(m.imgId!)).then((u) => ok && setUrl(u));
    return () => {
      ok = false;
    };
  }, [m.imgId]);
  return (
    <div className={cn("flex gap-2 rise", mine && "justify-end")}>
      {!mine && isGroup && peer && <Avatar name={peer.name} size={26} />}
      <div className={cn("max-w-[80%] px-3 py-2 border-2", mine ? "bg-accent text-onaccent border-accent" : "bg-panel2 border-line")}>
        {!mine && isGroup && peer && <div className="font-mono text-[7px] text-accent mb-0.5">{peer.name.split(" ")[0].toUpperCase()}</div>}
        {m.imgId && (url ? <img src={url} alt="" className="max-w-full pixelated mb-1" /> : <div className="font-mono text-[8px] opacity-60 mb-1">LOADING…</div>)}
        {m.text && <div className="font-body text-lg leading-tight break-words">{m.text}</div>}
        <div className={cn("font-mono text-[6.5px] mt-0.5 text-right", mine ? "opacity-70" : "text-dust")}>{clock(m.at)}</div>
      </div>
    </div>
  );
}
