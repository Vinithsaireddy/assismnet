import fs from "fs";
import { defineConfig, devices } from "@playwright/test";

// Portable browser resolution: uses installed Google Chrome channel when available
// without hardcoding OS-specific paths, falling back cleanly to Playwright bundled Chromium.
const hasSystemChrome =
  process.platform === "linux"
    ? fs.existsSync("/usr/bin/google-chrome")
    : false;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(hasSystemChrome ? { channel: "chrome" } : {}),
      },
    },
  ],
  webServer: {
    command: "npm run start -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
