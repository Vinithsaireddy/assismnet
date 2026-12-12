import sharp from "sharp";
import { vision as v, type Sample, type Point } from "@/config/vision";
import type { InferenceSession } from "onnxruntime-node";

let session: Promise<InferenceSession> | undefined;
let running = 0;
const side = 640;
export type Detection = Point & {
  w: number;
  h: number;
  score: number;
  context: string;
};
export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function iou(a: Detection, b: Detection) {
  const span = (x: number, w: number, y: number, h: number) =>
    Math.max(
      0,
      Math.min(x + w / 2, y + h / 2) - Math.max(x - w / 2, y - h / 2),
    );
  const intersection = span(a.x, a.w, b.x, b.w) * span(a.y, a.h, b.y, b.h);
  return intersection / (a.w * a.h + b.w * b.h - intersection);
}
export function appearance(rgb: Uint8Array, box: Detection) {
  const sides = [
    new Set<number>(),
    new Set<number>(),
    new Set<number>(),
    new Set<number>(),
  ];
  let n = 0,
    sum = 0,
    squares = 0,
    edges = 0,
    bright = 0;
  for (
    let y = Math.max(1, Math.floor((box.y - box.h / 2) * 480));
    y < Math.min(480, (box.y + box.h / 2) * 480);
    y++
  ) {
    for (
      let x = Math.max(1, Math.floor((box.x - box.w / 2) * side));
      x < Math.min(side, (box.x + box.w / 2) * side);
      x++
    ) {
      const i = ((y + 80) * side + x) * 3 + 1;
      const light = rgb[i];
      n++;
      sum += light;
      squares += light * light;
      if (light > v.saturated) bright++;
      if (
        Math.max(
          Math.abs(light - rgb[i - Math.min(x, v.edgeSpan) * 3]),
          Math.abs(light - rgb[i - 3 * side * v.edgeSpan]),
        ) > v.edge
      ) {
        edges++;
        const dx = (x / side - box.x) / box.w + 0.5,
          dy = (y / 480 - box.y) / box.h + 0.5;
        if (dx < v.border) sides[0].add(y);
        if (dx > 1 - v.border) sides[1].add(y);
        if (dy < v.border) sides[2].add(x);
        if (dy > 1 - v.border) sides[3].add(x);
      }
    }
  }
  const supported = sides.filter(
    (line, i) =>
      line.size / (i < 2 ? box.h * 480 : box.w * side) >= v.minSideEdges,
  );
  return (
    supported.length >= v.minSides &&
    n > 0 &&
    bright / n < v.maxGlare &&
    edges / n >= v.minEdges &&
    Math.sqrt(squares / n - (sum / n) ** 2) >= v.minContrast
  );
}

function phoneSized(box: Detection) {
  const ratio =
    Math.min(box.w * side, box.h * 480) / Math.max(box.w * side, box.h * 480);
  const area = box.w * box.h;
  return (
    ratio >= v.minAspect &&
    ratio <= v.maxAspect &&
    area >= v.minArea &&
    area <= v.maxArea
  );
}

export function context(
  box: Detection,
  s: Sample,
  keyboards: Detection[] = [],
) {
  if (!phoneSized(box)) return "";
  if (s.face) {
    const relative = Math.max(box.w, box.h * 0.75) / s.face.width;
    if (relative < v.minFaceRatio || relative > v.maxFaceRatio) return "";
  }
  // Fingertips normally touch the border, not the phone's centre.
  if (
    s.hands.some(
      (p) =>
        Math.hypot(
          Math.max(0, Math.abs(p.x - box.x) - box.w / 2),
          Math.max(0, Math.abs(p.y - box.y) - box.h / 2),
        ) < v.nearHand,
    )
  )
    return "near hand";
  if (
    s.face &&
    box.h * 0.75 < v.eyewearHeight * s.face.width &&
    distance(s.face, box) < v.glassesRadius * s.face.width
  )
    return "";
  if (s.face && distance(s.face, box) < v.nearFace * s.face.width)
    return "near face";
  if (
    box.score >= v.deskPhoneConfidence &&
    keyboards.some(
      (k) => distance(k, box) < v.keyboardDistance && iou(k, box) < v.overlap,
    )
  )
    return "near keyboard";
  return box.y > v.deskY && box.score >= v.deskConfidence ? "desk zone" : "";
}

export function acceptPhone(
  box: Detection,
  sample: Sample,
  keyboards: Detection[] = [],
) {
  if (box.score < v.minObject) return "";
  // Context is a precision aid, not a hard gate: a phone held up with the hand
  // out of frame still needs to reach review. The fallback still requires a
  // phone-shaped box so giant false boxes cannot bypass the geometry checks.
  return (
    context(box, sample, keyboards) ||
    (phoneSized(box) && box.score >= v.strongPhone ? "high confidence" : "")
  );
}

export async function detect(
  image: Buffer,
  sample: Sample,
): Promise<Detection | null> {
  if (running >= v.maxParallel) throw Error("Busy");
  running++;
  try {
    const ort = await import("onnxruntime-node");
    const model = await (session ??= ort.InferenceSession.create(
      process.cwd() + "/vision/phone.onnx",
      { intraOpNumThreads: 2, interOpNumThreads: 1 },
    ).catch((error) => {
      session = undefined;
      throw error;
    }));
    const rgb = await sharp(image)
      .resize(side, 480, { fit: "fill" })
      .extend({ top: 80, bottom: 80, left: 0, right: 0, background: "#727272" })
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer();
    const plane = side * side;
    const input = new Float32Array(plane * 3);
    for (let i = 0; i < plane; i++)
      for (let c = 0; c < 3; c++) input[i + c * plane] = rgb[i * 3 + c] / 255;
    const out = (
      await model.run({
        [model.inputNames[0]]: new ort.Tensor("float32", input, [
          1,
          3,
          side,
          side,
        ]),
      })
    )[model.outputNames[0]];
    if (out.dims[1] !== 84) throw Error("Unexpected detector output");
    const a = out.data as Float32Array,
      n = out.dims[2];
    // COCO keyboard (66) gives desk context even if the hands are partly hidden.
    const keyboards: Detection[] = [];
    for (let i = 0; i < n; i++) {
      if (a[70 * n + i] >= v.keyboardConfidence)
        keyboards.push({
          x: a[i] / side,
          y: (a[n + i] - 80) / 480,
          w: a[2 * n + i] / side,
          h: a[3 * n + i] / 480,
          score: a[70 * n + i],
          context: "keyboard",
        });
    }
    const phones: Detection[] = [],
      other: Detection[] = [];
    for (let i = 0; i < n; i++) {
      const score = a[71 * n + i];
      const competing = Math.max(
        a[66 * n + i],
        a[67 * n + i],
        a[69 * n + i],
        a[77 * n + i],
      );
      if (score < v.minObject && competing < v.conflict) continue;
      const box = {
        x: a[i] / side,
        y: (a[n + i] - 80) / 480,
        w: a[2 * n + i] / side,
        h: a[3 * n + i] / 480,
        score,
        context: "",
      };
      if (competing >= v.conflict) other.push(box);
      if (score >= v.minObject && score > competing) {
        const where = acceptPhone(box, sample, keyboards);
        if (where) {
          box.context = where;
          phones.push(box);
        }
      }
    }
    return (
      phones
        .sort((a, b) => b.score - a.score)
        .find(
          (b) =>
            !other.some((o) => iou(o, b) > v.overlap) && appearance(rgb, b),
        ) ?? null
    );
  } finally {
    running--;
  }
}
