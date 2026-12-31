import { defineConfig, devices } from "@playwright/test";

import { PASS_FILE } from "./e2e/vercelPass";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  // Gets CI through Vercel's login on a real preview. Does nothing anywhere else.
  globalSetup: "./e2e/vercelPass.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    ...(process.env.E2E_VERCEL_BYPASS ? { storageState: PASS_FILE } : {}),
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Safari's engine, as an iPhone. Only the scanner's load check and
      // the iPhone check run here (CI installs WebKit for those jobs).
      name: "webkit",
      use: { ...devices["iPhone 15"] },
      testMatch: /(scan-safari|iphone)\.spec\.ts$/,
    },
  ],
});
