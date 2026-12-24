// Notifications: (1) in-app glass toasts (hamesha kaam karte hain)
//              (2) system Notification API (user permission maangta hai)
//              (3) ek chhota history jo profile/me me dikhta hai.

export type NotifKind = "rep" | "set" | "step" | "chat" | "duel" | "info" | "warn";

export interface Notif {
  id: string;
  kind: NotifKind;
  title: string;
  body?: string;
  at: number;
  read?: boolean;
}

type Listener = (n: Notif[]) => void;
type ToastListener = (n: Notif & { leaving?: boolean; gone?: boolean }) => void;

let history: Notif[] = [];
const listeners = new Set<Listener>();
const toastListeners = new Set<ToastListener>();

let systemPerm: NotificationPermission | "unsupported" =
  typeof Notification === "undefined" ? "unsupported" : Notification.permission;

export function notifyPermission() {
  return systemPerm;
}

export async function requestNotifyPermission() {
  if (typeof Notification === "undefined") {
    systemPerm = "unsupported";
    return "unsupported" as const;
  }
  try {
    const p = await Notification.requestPermission();
    systemPerm = p;
    return p;
  } catch {
    systemPerm = "denied";
    return "denied" as const;
  }
}

function emit() {
  const snap = [...history];
  listeners.forEach((l) => l(snap));
}

export function subscribe(l: Listener) {
  listeners.add(l);
  l([...history]);
  return () => {
    listeners.delete(l);
  };
}

export function subscribeToasts(l: ToastListener) {
  toastListeners.add(l);
  return () => {
    toastListeners.delete(l);
  };
}

export function history_() {
  return history;
}

export function clearHistory() {
  history = [];
  emit();
}

export function markAllRead() {
  history = history.map((n) => ({ ...n, read: true }));
  emit();
}

export interface NotifyOpts {
  kind?: NotifKind;
  /** system notification bhi bhejo (permission ho to) */
  system?: boolean;
  /** toast dikhao (default true) */
  toast?: boolean;
  /** toast kitni der ruke (ms) */
  ms?: number;
  /** same title wala toast dobara mat dikhao */
  dedupe?: boolean;
}

let lastTitle = "";
let lastTitleAt = 0;

export function notify(title: string, body?: string, o: NotifyOpts = {}) {
  const kind = o.kind ?? "info";
  if (o.dedupe !== false && title === lastTitle && Date.now() - lastTitleAt < 1200) return;
  lastTitle = title;
  lastTitleAt = Date.now();

  const n: Notif = { id: Math.random().toString(36).slice(2), kind, title, body, at: Date.now() };
  history = [n, ...history].slice(0, 60);
  emit();

  if (o.toast !== false) {
    toastListeners.forEach((l) => l(n));
    const ms = o.ms ?? 2600;
    window.setTimeout(() => {
      toastListeners.forEach((l) => l({ ...n, leaving: true }));
      window.setTimeout(() => toastListeners.forEach((l) => l({ ...n, leaving: true, gone: true })), 260);
    }, ms);
  }

  if (o.system && typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification(title, { body, tag: n.id, silent: false });
    } catch {
      /* ignore */
    }
  }
  return n;
}

/** Rep-complete wala standard notification. */
export function notifySetDone(kind: string, reps: number, rejected: number, extra?: string) {
  const repCount = `${reps} ${reps === 1 ? "rep" : "reps"}`;
  const rejectedCount = `${rejected} ${rejected === 1 ? "rep" : "reps"} rejected`;
  notify(`${kind} complete — ${repCount}`, rejected ? `${rejectedCount}${extra ? " · " + extra : ""}` : extra, {
    kind: "set",
    system: true,
    ms: 3200,
  });
}
