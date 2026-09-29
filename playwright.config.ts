import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "browser.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120000,
  use: {
    reducedMotion: "reduce",
    actionTimeout: 8000,
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:4312",
    headless: true,
    viewport: { width: 1505, height: 1045 },
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `DEMO_MODE=true APP_ORIGIN=http://127.0.0.1:4312 DATA_DIR=.data/browser-qa-${Date.now()} PORT=4312 npm start`,
        url: "http://127.0.0.1:4312/api/health",
        reuseExistingServer: false,
        stdout: "ignore",
        stderr: "pipe",
      },
  reporter: "list",
});
