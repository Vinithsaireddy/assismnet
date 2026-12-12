import type {
  FaceLandmarker,
  ObjectDetector,
} from "@mediapipe/tasks-vision";
import {
  vision as v,
  type Pose,
  type Point,
  type Sample,
} from "@/config/vision";

let face: Promise<FaceLandmarker> | undefined;
let objectDetector: Promise<ObjectDetector> | undefined;

/**
 * Emscripten/TFLite WASM writes benign `INFO: Created TensorFlow Lite XNNPACK delegate for CPU.`
 * lines to stderr -> console.error, which triggers a false red error overlay in Next.js dev mode.
 * Filter only those TFLite INFO lines while passing real errors through untouched.
 */
function quietTflite<T>(fn: () => T): T {
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    if (first.startsWith("INFO:") && first.includes("TensorFlow Lite")) {
      return;
    }
    origError.apply(console, args);
  };
  try {
    return fn();
  } finally {
    console.error = origError;
  }
}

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
      quietTflite(() =>
        lib.FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: "/vision/face.task" },
          numFaces: 3,
          minFaceDetectionConfidence: v.faceConfidence,
          minFacePresenceConfidence: v.faceConfidence,
          outputFacialTransformationMatrixes: true,
        }),
      ),
    )
    .catch((error) => {
      face = undefined;
      throw error;
    }));
}

function phoneDetector() {
  return (objectDetector ??= models()
    .then(({ lib, files }) =>
      quietTflite(() =>
        lib.ObjectDetector.createFromOptions(files, {
          baseOptions: { modelAssetPath: "/vision/object.tflite" },
          runningMode: "IMAGE",
          categoryAllowlist: ["cell phone"],
          scoreThreshold: v.minObject,
          maxResults: 3,
        }),
      ),
    )
    .catch((error) => {
      objectDetector = undefined;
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

export async function landmarks(canvas: HTMLCanvasElement, withPhone: boolean) {
  const sample: Sample = {
    faces: null,
    face: null,
    hands: [],
    delta: null,
    phone: withPhone ? undefined : null,
  };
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

  const faceModel = await faces();
  const result = quietTflite(() => faceModel.detect(canvas));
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

  if (withPhone) {
    try {
      const detector = await phoneDetector();
      const detected = quietTflite(() => detector.detect(canvas));
      const best = detected.detections
        .map((d) => {
          const cat = d.categories?.[0];
          const box = d.boundingBox;
          if (!cat || !box || box.width <= 0 || box.height <= 0) return null;
          return {
            x: (box.originX + box.width / 2) / canvas.width,
            y: (box.originY + box.height / 2) / canvas.height,
            w: box.width / canvas.width,
            h: box.height / canvas.height,
            score: cat.score,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.score - a.score)[0];
      sample.phone = best ?? null;
    } catch {
      // Fall back to server-side YOLO if browser MediaPipe ObjectDetector fails
      sample.phone = undefined;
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
