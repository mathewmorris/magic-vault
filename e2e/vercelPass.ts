import { request } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Where the pass is kept for the run. Outside the repo, so no artifact picks it up. */
export const PASS_FILE = join(process.env.RUNNER_TEMP ?? tmpdir(), "vercel-pass.json");

/**
 * Real Vercel previews only open for someone signed in to Vercel. CI trades
 * its key (E2E_VERCEL_BYPASS) for Vercel's own cookie before the tests start,
 * and every test uses the cookie.
 *
 * The key goes in this one request and nowhere else. As an extraHTTPHeaders
 * setting, like Vercel's docs show, it would also go to every site a page
 * loads from, like Scryfall's card images. The cookie only works on this one
 * preview address, the key on every deploy.
 */
export default async function getVercelPass() {
  const key = process.env.E2E_VERCEL_BYPASS;
  if (!key) return;
  const baseURL = process.env.E2E_BASE_URL;
  if (!baseURL) throw new Error("E2E_VERCEL_BYPASS needs E2E_BASE_URL, the preview to open");

  const ctx = await request.newContext({ baseURL });
  try {
    await ctx.get("/about", {
      headers: { "x-vercel-protection-bypass": key, "x-vercel-set-bypass-cookie": "true" },
      maxRedirects: 0,
    });
    const res = await ctx.get("/about", { maxRedirects: 0 });
    if (res.status() !== 200) {
      throw new Error(`Vercel didn't let CI into the preview (${res.status()}). Is VERCEL_AUTOMATION_BYPASS_SECRET still right?`);
    }
    await ctx.storageState({ path: PASS_FILE });
  } finally {
    await ctx.dispose();
  }
}
