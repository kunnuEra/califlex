import { Capacitor, registerPlugin } from "@capacitor/core";

export interface RunStatus {
  running: boolean;
  paused: boolean;
  steps: number;
  elapsedSec: number;
  hasStepCounter: boolean;
  distanceKm: number;
  hasLocation: boolean;
  locationPrecise: boolean;
  pathCount: number;
  suspicious: number;
}

interface RunTrackerPlugin {
  start(opts?: { reset?: boolean }): Promise<RunStatus>;
  pause(): Promise<RunStatus>;
  resume(): Promise<RunStatus>;
  stop(): Promise<RunStatus>;
  getStatus(): Promise<RunStatus>;
  getPath(): Promise<{ path: string }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
}

const RunTracker = registerPlugin<RunTrackerPlugin>("RunTracker");

export function isNativeRunTracker() {
  return Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("RunTracker");
}

export const runNative = {
  start: (reset: boolean) => RunTracker.start({ reset }),
  pause: () => RunTracker.pause(),
  resume: () => RunTracker.resume(),
  stop: () => RunTracker.stop(),
  getStatus: () => RunTracker.getStatus(),
  getPath: () => RunTracker.getPath(),
  requestNotificationPermission: () => RunTracker.requestNotificationPermission(),
};
