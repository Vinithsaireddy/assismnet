import { cpSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
for (const [path, sha] of Object.entries({
  "vision/phone.onnx":
    "162ec5e9d2886fc411e4b81811c731e81a72c8f85571de1e0ab040833d92d4f2",
  "public/vision/face.task":
    "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
  "public/vision/hand.task":
    "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
}))
  if (createHash("sha256").update(readFileSync(path)).digest("hex") !== sha)
    throw Error("Unexpected model " + path);
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/vision/wasm", {
  recursive: true,
});
