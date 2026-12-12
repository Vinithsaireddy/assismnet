// Replay private local clips through the same landmark, detector and tracking code.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { Track } from "../src/lib/proctoring/tracker";
import { detect } from "../src/lib/proctoring/yolo";
import { DEFAULT_PROCTORING_CONFIG } from "../src/config/proctoring";
import type { Sample } from "../src/config/vision";
import sharp from "sharp";

const metrics = new Map<
  string,
  { tp: number; fp: number; fn: number; seconds: number; clips: number }
>();
function update(
  key: string,
  positive: boolean,
  alerts: number,
  seconds: number,
) {
  const row = metrics.get(key) ?? { tp: 0, fp: 0, fn: 0, seconds: 0, clips: 0 };
  row.clips++;
  if (positive) {
    if (alerts) row.tp++;
    else row.fn++;
  } else {
    row.seconds += seconds;
    row.fp += alerts;
  }
  metrics.set(key, row);
}
async function main() {
  const dir = process.argv[2] || "vision/recordings";
  const folders = readdirSync(dir)
    .map((f) => dir + "/" + f)
    .filter((f) => existsSync(f + "/labels.json"));
  if (!folders.length) throw Error("No completed recordings");
  const bundle = await build({
    entryPoints: ["src/lib/proctoring/landmarks.ts"],
    bundle: true,
    write: false,
    globalName: "mp",
    format: "iife",
    platform: "browser",
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<canvas width='320' height='240'></canvas>",
        });
      if (!/^\/vision\/(wasm\/)?[\w-]+\.(task|wasm|js)$/.test(path))
        return route.abort();
      return route.fulfill({
        path: "public" + path,
        contentType: path.endsWith("wasm")
          ? "application/wasm"
          : path.endsWith("js")
            ? "text/javascript"
            : "application/octet-stream",
      });
    });
    await page.goto("http://localhost/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const folder of folders) {
      const { positive, conditions, seconds } = JSON.parse(
        readFileSync(folder + "/labels.json", "utf8"),
      );
      const t = new Track();
      let alerts = 0;
      const files = readdirSync(folder)
        .filter((f) => /^\d+\.jpg$/.test(f))
        .sort();
      if (!files.length) throw Error("Empty labeled clip");
      for (const f of files) {
        const jpeg = readFileSync(folder + "/" + f);
        const sample = await page.evaluate(
          async (src) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            const c = document.querySelector("canvas")!;
            c.getContext("2d")!.drawImage(img, 0, 0);
            const mp = (
              window as unknown as {
                mp: {
                  landmarks: (
                    c: HTMLCanvasElement,
                    h: boolean,
                  ) => Promise<{ sample: Sample }>;
                };
              }
            ).mp;
            return (await mp.landmarks(c, true)).sample;
          },
          "data:image/jpeg;base64," + jpeg.toString("base64"),
        );
        const d = await detect(await sharp(jpeg).jpeg().toBuffer(), sample);
        alerts += t
          .update(parseInt(f, 10), sample, DEFAULT_PROCTORING_CONFIG, d)
          .filter((a) => a.kind.startsWith("PHONE")).length;
      }
      for (const tag of new Set<string>(["overall", ...conditions]))
        update(tag, positive, alerts, seconds);
    }
    console.table(
      Array.from(metrics, ([condition, r]) => ({
        condition,
        ...r,
        precision: r.tp + r.fp ? r.tp / (r.tp + r.fp) : null,
        recall: r.tp + r.fn ? r.tp / (r.tp + r.fn) : null,
        falseAlertsPerHour: r.seconds ? (r.fp * 3600) / r.seconds : null,
      })),
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
