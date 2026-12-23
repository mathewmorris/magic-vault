import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

// Real Vercel previews are closed to anyone without a key (src/middleware.ts).
// CI's key goes in a cookie tied to the preview. Don't use extraHTTPHeaders for
// it: those also go to every site a page loads from, like Scryfall's images.
const previewKey = process.env.E2E_PREVIEW_KEY;
const { hostname, protocol } = new URL(baseURL);
const keyCookie = {
  name: "mv_preview_key",
  value: encodeURIComponent(previewKey ?? ""),
  domain: hostname,
  path: "/",
  expires: -1,
  httpOnly: true,
  secure: protocol === "https:",
  sameSite: "Lax" as const,
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    ...(previewKey ? { storageState: { cookies: [keyCookie], origins: [] } } : {}),
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      // Safari's engine, as an iPhone. Only the scanner's load check, the
      // iPhone check and the preview gate's checks run here (CI installs WebKit
      // for those jobs).
      name: "webkit",
      use: { ...devices["iPhone 15"] },
      testMatch: /(scan-safari|iphone|preview-gate)\.spec\.ts$/,
    },
  ],
});
