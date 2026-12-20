import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

// Real Vercel previews are closed to anyone without a key (src/middleware.ts).
// CI's key rides along on every request when it's set.
const previewKey = process.env.E2E_PREVIEW_KEY;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    ...(previewKey ? { extraHTTPHeaders: { "x-preview-key": previewKey } } : {}),
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Safari's engine, as an iPhone. Only the scanner's load check and the
      // preview gate's link check run here (CI installs WebKit for those jobs).
      name: "webkit",
      use: { ...devices["iPhone 15"] },
      testMatch: /(scan-safari|preview-gate)\.spec\.ts$/,
    },
  ],
});
