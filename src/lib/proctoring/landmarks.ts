import type { FaceLandmarker, HandLandmarker } from "@mediapipe/tasks-vision";
import {
  vision as v,
  type Pose,
  type Point,
  type Sample,
} from "@/config/vision";

let face: Promise<FaceLandmarker> | undefined;
let hand: Promise<HandLandmarker> | undefined;
async function models() {
  const lib = await import("@mediapipe/tasks-vision");
  return {
    lib,
    files: await lib.FilesetResolver.forVisionTasks("/vision/wasm"),
  };
}
function faces() {
  return (face ??= models()
    .then(({ lib, files }) =>
      lib.FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/vision/face.task" },
        numFaces: 3,
        minFaceDetectionConfidence: v.faceConfidence,
        minFacePresenceConfidence: v.faceConfidence,
        outputFacialTransformationMatrixes: true,
      }),
    )
    .catch((error) => {
      face = undefined;
      throw error;
    }));
}
function hands() {
  return (hand ??= models()
    .then(({ lib, files }) =>
      lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/vision/hand.task" },
        numHands: 2,
        minHandDetectionConfidence: v.handConfidence,
        minHandPresenceConfidence: v.handConfidence,
      }),
    )
    .catch((error) => {
      hand = undefined;
      throw error;
    }));
}
function eye(
  p: Point[],
  left: number,
  right: number,
  up: number,
  down: number,
  iris: number,
) {
  const w = p[right].x - p[left].x;
  if (w <= 0 || (p[down].y - p[up].y) / w < v.eyeOpen) return null;
  return (p[iris].x - p[left].x) / w;
}
export async function landmarks(canvas: HTMLCanvasElement, withHands: boolean) {
  const sample: Sample = { faces: null, face: null, hands: [], delta: null };
  let pose: Pose | null = null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 16) sum += pixels[i + 1];
  const luma = (sum * 16) / pixels.length;
  if (luma < v.dark || luma > v.bright) {
    ctx.filter =
      luma < v.dark ? "brightness(155%) contrast(115%)" : "brightness(80%)";
    ctx.drawImage(canvas, 0, 0);
    ctx.filter = "none";
  }
  const result = (await faces()).detect(canvas);
  const visible = result.faceLandmarks
    .map((p, i) => ({ p, i, width: Math.abs(p[454].x - p[234].x) }))
    .filter((x) => x.width >= v.minFaceWidth);
  sample.faces = visible.length;
  if (visible.length === 1) {
    const { p, i, width } = visible[0];
    sample.face = { x: p[1].x, y: p[1].y, width };
    const m = result.facialTransformationMatrixes[i]?.data;
    const a = eye(p, 33, 133, 159, 145, 468),
      b = eye(p, 362, 263, 386, 374, 473);
    const deg = 180 / Math.PI;
    if (m)
      pose = {
        yaw: Math.atan2(-m[2], Math.hypot(m[0], m[1])) * deg,
        pitch: Math.atan2(m[6], m[10]) * deg,
        roll: Math.atan2(m[1], m[0]) * deg,
        iris: a === null || b === null ? null : (a + b) / 2,
      };
  }
  if (withHands) {
    try {
      sample.hands = (await hands())
        .detect(canvas)
        .landmarks.flatMap((p) =>
          [4, 8, 9, 20].map((i) => ({ x: p[i].x, y: p[i].y })),
        );
    } catch {
      /* Face and desk context still available. */
    }
  }
  return { sample, pose };
}
export function frame(video: HTMLVideoElement) {
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 240;
  c.getContext("2d", { willReadFrequently: true })!.drawImage(
    video,
    0,
    0,
    320,
    240,
  );
  return c;
}
export function baseline(poses: Pose[]): Pose {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const iris = poses.flatMap((p) => (p.iris === null ? [] : [p.iris]));
  return {
    yaw: mean(poses.map((p) => p.yaw)),
    pitch: mean(poses.map((p) => p.pitch)),
    roll: mean(poses.map((p) => p.roll)),
    iris: iris.length ? mean(iris) : null,
  };
}
export const calibration = new Map<string, Pose>();
export async function calibrate(video: HTMLVideoElement, id: string) {
  calibration.delete(id);
  const poses: Pose[] = [];
  for (let i = 0; i < v.calibrationFrames; i++) {
    const { sample, pose } = await landmarks(frame(video), false);
    if (!pose) return sample.faces;
    poses.push(pose);
    await new Promise((r) => setTimeout(r, 140));
  }
  calibration.set(id, baseline(poses));
  return 1;
}
