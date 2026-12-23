/* ===========================================================================
   Chat images — IndexedDB me blob store.
   Kyun IndexedDB? localStorage ki limit ~5MB hoti hai aur wo sync blocking
   hota hai; image bytes heavy hain. IndexedDB async hai aur bahut zyada
   jagah deta hai. Sab kuch isi device pe rehta hai — koi upload nahi.
   ========================================================================= */

const DB = "califlex-media";
const STORE = "imgs";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

export async function putImage(key: string, blob: Blob) {
  const db = await open();
  return new Promise<void>((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function getImage(key: string): Promise<Blob | null> {
  const db = await open();
  return new Promise((res) => {
    const tx = db.transaction(STORE, "readonly");
    const rq = tx.objectStore(STORE).get(key);
    rq.onsuccess = () => res((rq.result as Blob) ?? null);
    rq.onerror = () => res(null);
  });
}

export async function delImage(key: string) {
  const db = await open();
  return new Promise<void>((res) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}

/** Image ko chhota karke blob banao (chat ke liye) */
export async function compress(file: File, max = 720, quality = 0.72): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", quality));
  return blob ?? file;
}

/** key → object URL (cache ke saath, warna har render pe naya URL banega) */
const urlCache = new Map<string, string>();
export async function imageUrl(key: string): Promise<string | null> {
  const hit = urlCache.get(key);
  if (hit) return hit;
  const b = await getImage(key);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(key, u);
  return u;
}
