import QRCode from "qrcode";

/* ===========================================================================
   makeThemedQr — CALIFLEX themed connect-QR
   ---------------------------------------------------------------------------
   • Accent (yellow) background + dark modules  → theme se match, high contrast
   • Beech me CaliGlyph logo                     → branding (Logos.tsx jaisa)
   • errorCorrectionLevel "H" (30%)              → logo ke neeche ka data bhi scan ho
   Logo canvas par composite hota hai (qrcode lib me logo support nahi hai),
   isliye QR + SVG glyph dono image banake ek canvas pe draw karte hain.
   ========================================================================= */

/** CaliGlyph geometry — src/components/Logos.tsx ke CaliGlyph jaisa hi. */
function glyphSvg(color: string, size = 128): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${size}" height="${size}" fill="none">` +
    `<path d="M23.8 7.1A12 12 0 1 0 23.8 24.9" stroke="${color}" stroke-width="4" stroke-linecap="round"/>` +
    `<path d="M27 11.2v9.6M27 16h-7.5" stroke="${color}" stroke-width="3.2" stroke-linecap="round"/>` +
    `<circle cx="7" cy="7" r="1.6" fill="${color}"/>` +
    `</svg>`
  );
}

function svgToUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("img load fail"));
    img.src = src;
  });
}

/**
 * 6-digit verify code — QR payload (CF1 code) ke one-way hash se banta hai.
 * Dono phone par same payload se same code aayega, isliye doston se match
 * karke confirm kar sakte ho ki sahi code scan hua. 6-digit dekh kar asal
 * payload wapas nahi mil sakta. Ye pairing credential NAHI hai — asli
 * connection code QR/text me rehta hai; ye sirf safety fingerprint hai.
 */
export async function qrVerifyCode(codePayload: string): Promise<string> {
  const text = codePayload.trim();
  // Ek hi deterministic hash har origin par — crypto.subtle LAN-HTTP par
  // available nahi hota, wahan host/guest ke code mismatch ho jate.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return String((h1 ^ h2) % 1000000).padStart(6, "0");
}

export async function makeThemedQr(text: string): Promise<string> {
  // Fixed yellow/black style (brand QR jaisa) — theme accent se independent,
  // taaki har theme me QR ek jaisa dikhe aur scan contrast hamesha high rahe
  const accent = "#FFD60A";
  const ink = "#000000";

  // 1) yellow QR (black modules, H correction, quiet zone margin 3)
  const qrUrl = await QRCode.toDataURL(text, {
    margin: 3,
    width: 600,
    errorCorrectionLevel: "H",
    color: { dark: ink, light: accent },
  });

  const [qrImg, glyphImg] = await Promise.all([
    loadImage(qrUrl),
    loadImage(svgToUrl(glyphSvg(ink, 160))),
  ]);

  const size = qrImg.width || 600;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return qrUrl; // canvas na mile toh bina-logo QR fallback

  // QR poora draw karo
  ctx.drawImage(qrImg, 0, 0, size, size);

  // 2) logo tile ~24% — seamless (tile ka yellow QR background se match,
  // koi border nahi, image wale style jaisa). H correction (30%) is size ko
  // aaram se tolerate karta hai; glyph padding ke saath andar baithta hai.
  const box = Math.round(size * 0.24);
  const bx = Math.round((size - box) / 2);
  const by = bx;

  ctx.fillStyle = accent;
  ctx.fillRect(bx, by, box, box);

  // 3) glyph tile ke andar
  const pad = Math.round(box * 0.16);
  const gSize = box - pad * 2;
  ctx.drawImage(glyphImg, bx + pad, by + pad, gSize, gSize);

  return canvas.toDataURL("image/png");
}
