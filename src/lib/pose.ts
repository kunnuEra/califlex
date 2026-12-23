// Thin wrapper around MediaPipe Tasks Vision PoseLandmarker (runs 100% on-device, WASM + WebGL)
import type { PoseLandmarker } from "@mediapipe/tasks-vision";

const WASM = "/mediapipe/wasm";
const MODEL = "/models/pose_landmarker_lite.task";

let cache: { key: string; p: Promise<PoseLandmarker> } | null = null;

export function loadPose(_model: "lite" = "lite"): Promise<PoseLandmarker> {
  if (cache?.key === "lite") return cache.p;
  const p = (async () => {
    const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const fs = await FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: "GPU" | "CPU") =>
      PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.6,
        minPosePresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU");
    }
  })();
  cache = { key: "lite", p };
  p.catch(() => (cache = null));
  return p;
}
