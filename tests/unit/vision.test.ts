import { describe, it, expect } from "vitest";
import { Track } from "@/lib/proctoring/tracker";
import { appearance, acceptPhone, context, type Detection } from "@/lib/proctoring/yolo";
import type { Sample } from "@/config/vision";
import { proctoringConfigSchema } from "@/config/proctoring";
const p = proctoringConfigSchema.parse({});
const normal: Sample = {
  faces: 1,
  face: { x: 0.5, y: 0.35, width: 0.3 },
  hands: [],
  delta: null,
};
const phone: Detection = {
  x: 0.4,
  y: 0.8,
  w: 0.13,
  h: 0.3,
  score: 0.94,
  context: "desk zone",
};
function run(samples: (Detection | null)[], config = p) {
  const t = new Track();
  return samples.flatMap((d, i) => t.update(i * 650, normal, config, d));
}
describe("Sustained review signals", () => {
  it("resets on natural movement and gaps, ignores missing model output", () => {
    const t = new Track();
    for (let i = 0; i < 30; i++) {
      const faces = i < 3 ? 2 : i % 2 ? null : 1;
      expect(t.update(i * 650, { ...normal, faces }, p, null)).toEqual([]);
    }
    expect(t.update(40000, { ...normal, faces: 0 }, p, null)).toEqual([]);
  });
  it.each([
    [2, "MULTIPLE_FACES"],
    [0, "NO_FACE"],
  ] as const)("reports sustained face count %i once", (faces, kind) => {
    const t = new Track();
    const a = Array.from({ length: 13 }, (_, i) =>
      t.update(i * 650, { ...normal, faces }, p, null),
    ).flat();
    expect(a.map((x) => x.kind)).toEqual([kind]);
  });
  it("checks baseline deltas and respects disabled gaze", () => {
    for (const [yaw, enabled, expected] of [
      [0, true, ["GAZE"]],
      [0, false, []],
      [35, true, ["POSE"]],
    ] as const) {
      const t = new Track();
      const a = Array.from({ length: 16 }, (_, i) =>
        t.update(
          i * 650,
          { ...normal, delta: { yaw, pitch: 0, roll: 0, iris: 0.26 } },
          { ...p, gaze: { ...p.gaze, enabled } },
          null,
        ),
      ).flat();
      expect(a.map((x) => x.kind)).toEqual(expected);
    }
  });
  it("rejects flicker, jumps and background detections", () => {
    expect(run([phone, null, null, null, null, phone])).toEqual([]);
    expect(
      run([
        phone,
        { ...phone, x: 0.9 },
        phone,
        { ...phone, x: 0.9 },
        phone,
        phone,
      ]),
    ).toEqual([]);
    expect(context({ ...phone, x: 0.02, y: 0.03 }, normal)).toBe("");
    expect(context({ ...phone, w: 0.95, h: 0.8 }, normal)).toBe("");
    expect(context(phone, normal)).toBe("desk zone");
    expect(context(phone, { ...normal, hands: [{ x: 0.4, y: 0.81 }] })).toBe(
      "near hand",
    );
  });
  it("filters uniform shadows and clipped bright regions", () => {
    for (const value of [0, 40, 255])
      expect(appearance(new Uint8Array(640 * 640 * 3).fill(value), phone)).toBe(
        false,
      );
  });
  it("separates phone warning and high tier with overrides and cooldown", () => {
    expect(run(Array(12).fill(phone)).map((x) => x.kind)).toEqual([
      "PHONE_HIGH",
    ]);
    expect(run(Array(8).fill({ ...phone, score: 0.45 }))[0].kind).toBe(
      "PHONE_POSSIBLE",
    );
    expect(
      run(
        Array(8).fill({ ...phone, score: 0.45 }),
        proctoringConfigSchema.parse({ phone: { lowThreshold: 0.7 } }),
      ),
    ).toEqual([]);
  });
});

it("tolerates one intermittent second-face dropout but rejects sporadic sightings",()=>{
  const check=(counts:number[])=>{
    const tracker=new Track();
    return counts.flatMap((faces,i)=>tracker.update(650*i,{...normal,faces},p,null));
  };
  expect(check([2,2,2,2,1,2,2,2,2])).toMatchObject([{kind:"MULTIPLE_FACES"}]);
  expect(check([2,2,1,1,2,2,2,2,2])).toEqual([]);
  expect(check([2,1,2,1,2,1,2,1,2])).toEqual([]);
});
it("only gives a warning for a stable phone supported by keyboard context alone",()=>{
  const box={...phone,x:.55,y:.42};
  const keyboard={...phone,x:.39,y:.28};
  const unseen={...normal,faces:0,face:null};
  expect(context(box,unseen)).toBe("");
  expect(context({...box,score:.5},unseen,[keyboard])).toBe("");
  const reason=context(box,unseen,[keyboard]);
  expect(reason).toBe("near keyboard");
  expect(run(Array(9).fill({...box,context:reason}))).toMatchObject([{kind:"PHONE_POSSIBLE"}]);
});
it("accepts real phone boxes that are near-square once the hand is included",()=>{
  // Real YOLO boxes for a phone held in a hand are ~0.95 aspect and were
  // rejected by the old 0.86 cap before the near-hand check could run.
  const held = { x: 0.76, y: 0.25, w: 0.18, h: 0.25, score: 0.45, context: "" };
  const noFace = { ...normal, faces: 0, face: null };
  expect(context(held, noFace)).toBe("");
  // Slightly different box (with the hand) has the same near-square geometry.
  expect(
    acceptPhone(held, { ...noFace, hands: [{ x: 0.79, y: 0.3 }] }),
  ).toBe("near hand");
  expect(acceptPhone({ ...held, score: 0.9 }, noFace)).toBe("high confidence");
  expect(acceptPhone({ ...held, score: 0.5 }, noFace)).toBe("high confidence");
  expect(acceptPhone({ ...held, score: 0.4 }, noFace)).toBe("");
  // Oversized boxes are still rejected and the strong fallback only applies to
  // confined phone-shaped detections.
  expect(acceptPhone({ ...held, w: 0.95, h: 0.8, score: 0.9 }, noFace)).toBe("");
});
it("triggers snapshot alert reliably for MediaPipe browser phone detections", () => {
  const mpPhone: Detection = {
    x: 0.6,
    y: 0.5,
    w: 0.16,
    h: 0.28,
    score: 0.72,
    context: "mediapipe",
  };
  const alerts = run([mpPhone, mpPhone, mpPhone]);
  expect(alerts.map((a) => a.kind)).toEqual(["PHONE_HIGH"]);
  expect(alerts[0].reason).toContain("MediaPipe");
});
