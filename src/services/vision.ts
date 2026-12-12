import { z } from "zod";
import { vision as v } from "@/config/vision";
import type { ProctoringConfig } from "@/config/proctoring";
import { ServiceError } from "./assessmentService";
import { Track } from "@/lib/proctoring/tracker";
import { detect, type Detection } from "@/lib/proctoring/yolo";
import { decodeImage } from "@/repositories/monitor";

const coordinate = z.number().min(-1).max(2);
const point = z.object({ x: coordinate, y: coordinate });
const angle = z.number().min(-360).max(360);
const schema = z
  .object({
    faces: z.number().int().min(0).max(3).nullable(),
    face: point.extend({ width: z.number().positive().max(2) }).nullable(),
    hands: z.array(point).max(8),
    delta: z
      .object({
        yaw: angle,
        pitch: angle,
        roll: angle,
        iris: coordinate.nullable(),
      })
      .nullable(),
    phone: z
      .object({
        x: coordinate,
        y: coordinate,
        w: z.number().positive().max(2),
        h: z.number().positive().max(2),
        score: z.number().min(0).max(1),
      })
      .nullable()
      .optional(),
    snapshot: z
      .string()
      .max(120000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/),
  })
  .strict();
const tracks = new Map<string, Track>();
export async function analyze(
  id: string,
  raw: unknown,
  config: ProctoringConfig,
  now: number,
) {
  const parsed = schema.safeParse(raw);
  if (
    !parsed.success ||
    !config.cameraRequired ||
    !(config.phone.enabled || config.face.enabled || config.gaze.enabled)
  )
    throw new ServiceError(
      400,
      "INVALID_FRAME",
      "Invalid or disabled vision sample",
    );
  for (const [key, t] of tracks)
    if (!t.busy && now - t.last > v.idle) tracks.delete(key);
  const track = tracks.get(id) ?? new Track();
  if (
    track.busy ||
    now - track.last < v.minGap ||
    (!tracks.has(id) && tracks.size >= v.maxTracks)
  )
    throw new ServiceError(429, "BUSY", "Sampling too quickly");
  tracks.set(id, track);
  track.busy = true;
  try {
    const image = await decodeImage(parsed.data.snapshot);
    let phone: Detection | null = null;
    let unavailable = false;
    if (config.phone.enabled) {
      if (parsed.data.phone !== undefined) {
        // Browser MediaPipe ObjectDetector already ran on this frame
        phone = parsed.data.phone
          ? { ...parsed.data.phone, context: "mediapipe" }
          : null;
      } else {
        // Fallback to server-side ONNX YOLO when browser MediaPipe ObjectDetector did not run
        try {
          phone = await detect(image, parsed.data);
        } catch {
          unavailable = true;
        }
      }
    }
    const alerts = track.update(now, parsed.data, config, phone);
    const faceState=!(config.face.enabled||config.gaze.enabled)?"off":parsed.data.faces===null?"unavailable":"active";
    const phoneState=!config.phone.enabled?"off":unavailable?"unavailable":"active";
    return { alerts, image, unavailable, faceState, phoneState };
  } finally {
    track.busy = false;
  }
}
