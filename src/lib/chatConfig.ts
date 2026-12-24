export const GROUP_ROOM_PREFIX = "group:";
const TURN_CONFIG_KEY = "califlex.turnConfig";

export interface TurnConfig {
  urls: string;
  username: string;
  credential: string;
}

export const emptyTurnConfig = (): TurnConfig => ({ urls: "", username: "", credential: "" });

export function groupRoomId(code: string) {
  return `${GROUP_ROOM_PREFIX}${code}`;
}

export function isGroupRoomId(id: string) {
  return id.startsWith(GROUP_ROOM_PREFIX) && /^\d{6}$/.test(id.slice(GROUP_ROOM_PREFIX.length));
}

export function loadTurnConfig(): TurnConfig {
  try {
    const raw = localStorage.getItem(TURN_CONFIG_KEY);
    if (!raw) return emptyTurnConfig();
    const config = JSON.parse(raw) as Partial<TurnConfig>;
    return {
      urls: typeof config.urls === "string" ? config.urls : "",
      username: typeof config.username === "string" ? config.username : "",
      credential: typeof config.credential === "string" ? config.credential : "",
    };
  } catch {
    return emptyTurnConfig();
  }
}

export function turnIceServer(config: TurnConfig): RTCIceServer | null {
  const urls = config.urls.split(/[,\n]/).map((url) => url.trim()).filter(Boolean);
  if (!urls.length) {
    if (config.username.trim() || config.credential.trim()) throw new Error("Enter TURN server URLs with credentials, or clear all fields.");
    return null;
  }
  if (urls.some((url) => !/^turns?:[^\s,]+$/i.test(url))) {
    throw new Error("TURN URLs must start with turn: or turns:.");
  }
  if (!config.username.trim() || !config.credential.trim()) {
    throw new Error("TURN username and credential are both required.");
  }
  return { urls: urls.length === 1 ? urls[0] : urls, username: config.username.trim(), credential: config.credential };
}

export function saveTurnConfig(config: TurnConfig) {
  const hasAnyValue = Object.values(config).some((value) => value.trim());
  if (!hasAnyValue) {
    localStorage.removeItem(TURN_CONFIG_KEY);
    return;
  }
  turnIceServer(config);
  localStorage.setItem(TURN_CONFIG_KEY, JSON.stringify(config));
}
