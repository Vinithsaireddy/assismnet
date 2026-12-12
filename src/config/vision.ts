export const vision = {
  interval: 650,
  minGap: 380,
  maxGap: 2500,
  cooldown: 30000,
  idle: 90000,
  faceConfidence: 0.65,
  minFaceWidth: 0.09,
  calibrationFrames: 4,
  yaw: 26,
  pitch: 22,
  roll: 24,
  iris: 0.16,
  eyeOpen: 0.14,
  dark: 65,
  bright: 208,
  minObject: 0.28,
  minAspect: 0.29,
  maxAspect: 0.86,
  minArea: 0.003,
  maxArea: 0.21,
  minFaceRatio: 0.24,
  maxFaceRatio: 2.2,
  nearFace: 1.5,
  nearHand: 0.075,
  handConfidence: 0.35,
  eyewearHeight: 0.55,
  deskY: 0.68,
  saturated: 242,
  maxGlare: 0.48,
  border: 0.21,
  minSideEdges: 0.09,
  minSides: 2,
  glassesRadius: 0.39,
  deskConfidence: 0.5,
  keyboardConfidence: 0.65,
  deskPhoneConfidence: 0.8,
  keyboardDistance: 0.28,
  multiCoverage: 0.8,
  multiGap: 1600,
  stallMs: 5000,
  minContrast: 19,
  edge: 44,
  edgeSpan: 4,
  minEdges: 0.032,
  overlap: 0.3,
  maxDrift: 0.09,
  conflict: 0.32,
  window: 6,
  hits: 4,
  detectorWeight: 0.65,
  timeWeight: 0.2,
  contextWeight: 0.15,
  maxParallel: 2,
  maxTracks: 500,
  weights: {
    NO_FACE: 3,
    MULTIPLE_FACES: 8,
    POSE: 2,
    GAZE: 1,
    PHONE_POSSIBLE: 4,
    PHONE_HIGH: 10,
  },
};
export type VisionKind = keyof typeof vision.weights;
export type Point = { x: number; y: number };
export type Pose = {
  yaw: number;
  pitch: number;
  roll: number;
  iris: number | null;
};
export type Sample = {
  faces: number | null;
  face: (Point & { width: number }) | null;
  hands: Point[];
  delta: Pose | null;
};
