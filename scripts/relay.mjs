/* ===========================================================================
   CALIFLEX LAN RELAY — optional, sirf teri local network pe
   ---------------------------------------------------------------------------
   Kyun chahiye?
     • WebRTC 1:1 bilkul serverless chalta hai (Social → HOST/JOIN)
     • par "GLOBAL CHAT" (ek se zyada phone) ke liye ek fan-out chahiye
     • Cloud broker (Firebase/MQTT) use karenge toh tera rule toot jaata —
       isliye ye 60-line relay hai jo TERE PC pe chalta hai aur
       memory me rakhta hai. Band kiya = sab gayab. Kuch store nahi hota.

   Chalane ka tarika:
     node scripts/relay.mjs            # port 8787
     node scripts/relay.mjs 9000       # custom port

   Phir app me: Social → GLOBAL → relay URL  ws://<PC-IP>:8787
   (PC ka IP: `ipconfig` se, ya CaliFlex ke bottom bar pe dikhta hai)
   ========================================================================= */

import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { WebSocketServer } from "ws";

const PORT = Number(process.argv[2]) || 8787;

/** room code -> Set<ws> */
const rooms = new Map();
/** ws -> meta */
const meta = new Map();

/** 6-digit pair code -> {offer, answer, expiresAt} — lamba CF1 code backend
 *  me chhupa rehta hai, user ko sirf 6-digit code + chhota QR dikhta hai. */
const pairs = new Map();
const PAIR_TTL = 10 * 60 * 1000; // 10 minute
const createLog = new Map(); // ip -> create timestamps (rate limit)
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pairs) if (v.expiresAt < now) pairs.delete(k);
}, 60000).unref?.();

const http = createServer((req, res) => {
  // CORS — app (5173) alag origin se aata hai
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const sendJson = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const readBody = (done) => {
    let b = "";
    req.on("data", (c) => {
      b += c;
      if (b.length > 65536) req.destroy();
    });
    req.on("end", () => {
      try {
        done(JSON.parse(b || "{}"));
      } catch {
        done(null);
      }
    });
  };

  // ---- 6-digit pairing: POST /pair/create, GET /pair/:code, POST /pair/:code/answer ----
  const pairMatch = req.url.match(/^\/pair\/(\d{6})(\/answer)?\/?$/);
  if (req.url === "/pair/create" && req.method === "POST") {
    readBody((d) => {
      if (!d || !/^\d{6}$/.test(String(d.code ?? "")) || typeof d.offer !== "string" || !d.offer.startsWith("CF1.") || d.offer.length > 20000) {
        sendJson(400, { error: "invalid pair create" });
        return;
      }
      const now = Date.now();
      const ip = req.socket.remoteAddress || "lan";
      const hits = (createLog.get(ip) || []).filter((t) => now - t < 60000);
      hits.push(now);
      createLog.set(ip, hits);
      if (hits.length > 10) {
        sendJson(429, { error: "too many codes — thoda ruko" });
        return;
      }
      const existing = pairs.get(d.code);
      if (existing && existing.expiresAt > now) {
        sendJson(409, { error: "code exists" });
        return;
      }
      const expiresAt = now + PAIR_TTL;
      pairs.set(d.code, { offer: d.offer, answer: null, expiresAt });
      console.log(`[pair] code ${d.code} registered (10 min)`);
      sendJson(200, { ok: true, expiresAt });
    });
    return;
  }
  if (pairMatch && req.method === "GET" && !pairMatch[2]) {
    const entry = pairs.get(pairMatch[1]);
    if (!entry || entry.expiresAt < Date.now()) {
      pairs.delete(pairMatch[1]);
      sendJson(404, { error: "Pair code galat ya expire ho gaya" });
      return;
    }
    sendJson(200, { offer: entry.offer, answer: entry.answer, expiresAt: entry.expiresAt });
    return;
  }
  if (pairMatch && req.method === "POST" && pairMatch[2] === "/answer") {
    readBody((d) => {
      const entry = pairs.get(pairMatch[1]);
      if (!entry || entry.expiresAt < Date.now()) {
        sendJson(404, { error: "Pair code galat ya expire ho gaya" });
        return;
      }
      if (!d || typeof d.answer !== "string" || !d.answer.startsWith("CF1.") || d.answer.length > 20000) {
        sendJson(400, { error: "invalid answer" });
        return;
      }
      entry.answer = d.answer;
      console.log(`[pair] answer received for ${pairMatch[1]}`);
      sendJson(200, { ok: true });
    });
    return;
  }

  if (req.url === "/" || req.url === "") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<pre style="font:16px monospace;background:#070707;color:#ffd60a;padding:24px">` +
        `CALIFLEX LAN RELAY\n` +
        `status : running\n` +
        `rooms  : ${rooms.size}\n` +
        `clients: ${meta.size}\n\n` +
        `ws url : ws://${localIps()[0] ?? "localhost"}:${PORT}\n` +
        `NOTE   : in-memory only. Kuch save nahi hota.\n</pre>`,
    );
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server: http });

function localIps() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push(i.address);
  }
  return out;
}

function join(ws, code, name) {
  leave(ws);
  if (!rooms.has(code)) rooms.set(code, new Set());
  rooms.get(code).add(ws);
  meta.set(ws, { code, name: name || "athlete" });
  // room ka baki sabko batao kaun aaya
  broadcast(code, { t: "presence", peers: [...rooms.get(code)].filter((x) => x !== ws).map((x) => meta.get(x)?.name) }, ws);
  broadcast(code, { t: "joined", name: name || "athlete", total: rooms.get(code).size }, ws);
  console.log(`[+] ${name || "athlete"} joined #${code}  (${rooms.get(code).size} online)`);
}

function leave(ws) {
  const m = meta.get(ws);
  if (!m) return;
  const set = rooms.get(m.code);
  if (set) {
    set.delete(ws);
    broadcast(m.code, { t: "left", name: m.name, total: set.size });
    if (!set.size) rooms.delete(m.code);
  }
  meta.delete(ws);
}

function broadcast(code, obj, except) {
  const set = rooms.get(code);
  if (!set) return;
  const s = JSON.stringify(obj);
  for (const c of set) if (c !== except && c.readyState === 1) c.send(s);
}

wss.on("connection", (ws, req) => {
  ws.on("message", (buf) => {
    let d;
    try {
      d = JSON.parse(buf.toString());
    } catch {
      return;
    }
    const m = meta.get(ws);

    if (d.t === "hello") return join(ws, String(d.room || "global").slice(0, 24), String(d.name || "").slice(0, 40));

    if (!m) return;

    // 1) WebRTC signaling pass-through (offer/answer/ice) — 1-tap join ke liye
    if (d.t === "signal") {
      broadcast(m.code, { t: "signal", from: meta.get(ws)?.name, code: d.code, kind: d.kind }, ws);
      return;
    }

    // 2) chat fan-out — text ya image (base64). Sirf memory se guzarta hai.
    if (d.t === "chat") {
      broadcast(
        m.code,
        { t: "chat", id: d.id, from: m.name, text: String(d.text ?? "").slice(0, 2000), img: d.img, at: d.at },
        ws,
      );
      return;
    }

    if (d.t === "typing") {
      broadcast(m.code, { t: "typing", from: m.name, on: !!d.on }, ws);
    }
  });

  ws.on("close", () => leave(ws));
  ws.on("error", () => leave(ws));
});

http.listen(PORT, "0.0.0.0", () => {
  const ips = localIps();
  console.log(`\n  CALIFLEX LAN RELAY chalu hai`);
  console.log(`  ---------------------------`);
  console.log(`  local    : ws://localhost:${PORT}`);
  ips.forEach((ip) => console.log(`  phone ke liye: ws://${ip}:${PORT}`));
  console.log(`  \n  Data sirf memory me — restart = sab clear. Koi cloud nahi.\n`);
});
