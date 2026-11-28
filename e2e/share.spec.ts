import { test, expect, devices, type Page } from "@playwright/test";

// Share buttons on the card page, in a real browser. Run by the "Link
// previews" CI job, which seeds these cards (e2e/link-preview/seed-cards.mjs).
//
// E2E_SHOTS=<dir> saves screenshots of the share section there.

const GOBLIN_GRENADE = "c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c";
const DELVER = "6904ea20-e504-47da-95a0-08739fdde260";
const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;

function shareSection(page: Page) {
  return page.getByRole("region", { name: "Share this card" });
}

/**
 * In CI, `next start`'s own image optimizer gets 400 from Scryfall's image
 * host (it fetches without the headers Scryfall wants). On Vercel the
 * optimizer is Vercel's and the card art loads. Not what this spec checks.
 */
function isCiImageProxy(url: string) {
  return !!process.env.CI && url.includes("/_next/image");
}

/**
 * Requests that only fail off Vercel: its analytics scripts under /_vercel/
 * 404 on `next start`, and the CI image proxy (above).
 */
function isOffVercelOnly(url: string) {
  if (isCiImageProxy(url)) return true;
  try {
    return new URL(url).pathname.startsWith("/_vercel/");
  } catch {
    return false;
  }
}

/** Page errors, console errors, and failed or 4xx/5xx same-origin requests. */
function watchPage(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    // A failed load logs with the resource's own address as its location.
    const where = msg.location().url;
    if (isOffVercelOnly(where)) return;
    problems.push(`console: ${msg.text()} (${where})`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    // Next aborts prefetches it no longer needs when the page moves on.
    if (failure.includes("ERR_ABORTED")) return;
    problems.push(`failed: ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (isOffVercelOnly(response.url())) return;
    if (url.origin === new URL(page.url() || "http://x").origin && response.status() >= 400) {
      problems.push(`${response.status()} ${url.pathname}`);
    }
  });
  return problems;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const section = shareSection(page);
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/share-${name}.png` });
  await section.screenshot({ path: `${SHOTS}/share-${name}-section.png` });
}

/** The card page's own address, the one the share buttons should hand out. */
async function cardUrl(page: Page) {
  const ogUrl = await page.locator('meta[property="og:url"]').getAttribute("content");
  expect(ogUrl).toBeTruthy();
  return ogUrl!;
}

test.describe("desktop", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("Copy link copies the card's address and says so", async ({ page }) => {
    const problems = watchPage(page);
    await page.goto(`/card/${GOBLIN_GRENADE}`);
    const section = shareSection(page);
    await expect(section).toBeVisible();
    const url = await cardUrl(page);
    expect(url).toMatch(new RegExp(`/card/${GOBLIN_GRENADE}$`));

    // No share sheet on desktop Chromium here, so Copy link is the big one.
    await expect(section.getByRole("button", { name: "Share", exact: true })).toHaveCount(0);
    await expect(section.getByRole("link", { name: "Text this link" })).toHaveCount(0);
    await shot(page, "desktop");

    // Buttons are big enough to hit with a thumb.
    for (const button of await section.locator("button, a").all()) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    await section.getByRole("button", { name: /Copy link/ }).click();
    await expect(section.getByRole("button", { name: /Copied!/ })).toBeVisible();
    await expect(section.getByRole("status")).toContainText("Link copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await shot(page, "desktop-copied");
    await expect(section.getByRole("button", { name: /Copy link/ })).toBeVisible({ timeout: 5000 });

    expect(problems).toEqual([]);
  });

  test("site links point at each site's share page with the card's address", async ({ page }) => {
    await page.goto(`/card/${GOBLIN_GRENADE}`);
    const section = shareSection(page);
    const url = await cardUrl(page);
    const expected: Record<string, string> = {
      X: "https://x.com/intent/post",
      Reddit: "https://www.reddit.com/submit",
      Facebook: "https://www.facebook.com/sharer/sharer.php",
      Bluesky: "https://bsky.app/intent/compose",
    };
    for (const [name, page_] of Object.entries(expected)) {
      const link = section.getByRole("link", { name: `${name} (opens in a new tab)` });
      const href = await link.getAttribute("href");
      expect(href?.startsWith(page_), `${name} href ${href}`).toBe(true);
      expect(decodeURIComponent(href ?? "")).toContain(url);
      await expect(link).toHaveAttribute("target", "_blank");
    }
    const email = await section.getByRole("link", { name: "Email this link" }).getAttribute("href");
    expect(decodeURIComponent(email ?? "")).toContain("Goblin Grenade on Magic Vault");
    expect(decodeURIComponent(email ?? "")).toContain(url);

  });

  test("double-faced card shares under its full name", async ({ page }) => {
    await page.goto(`/card/${DELVER}`);
    const href = await shareSection(page).getByRole("link", { name: /^X/ }).getAttribute("href");
    expect(decodeURIComponent(href ?? "")).toContain("Delver of Secrets // Insectile Aberration on Magic Vault");
  });
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  test("Share opens the phone's share sheet with the card's address", async ({ page }) => {
    // Headless Chromium has no share sheet, so stand one in that records calls.
    await page.addInitScript(() => {
      const calls: ShareData[] = [];
      (window as unknown as { shareCalls: ShareData[] }).shareCalls = calls;
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: (data: ShareData) => {
          calls.push(data);
          return Promise.resolve();
        },
      });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    });
    const problems = watchPage(page);
    await page.goto(`/card/${GOBLIN_GRENADE}`);
    const section = shareSection(page);
    const url = await cardUrl(page);

    const share = section.getByRole("button", { name: "Share", exact: true });
    await expect(share).toBeVisible();
    await expect(section.getByRole("link", { name: "Text this link" })).toBeVisible();
    const sms = await section.getByRole("link", { name: "Text this link" }).getAttribute("href");
    expect(sms?.startsWith("sms:")).toBe(true);
    expect(decodeURIComponent(sms ?? "")).toContain(url);
    await shot(page, "phone");

    await share.click();
    const calls = await page.evaluate(() => (window as unknown as { shareCalls: ShareData[] }).shareCalls);
    expect(calls).toEqual([{ title: "Goblin Grenade on Magic Vault", text: "Goblin Grenade on Magic Vault", url }]);
    expect(problems).toEqual([]);
  });
});

for (const name of TEST_USERS) {
  test(`share buttons work for ${name}`, async ({ page, context }) => {
    test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const problems = watchPage(page);
    await page.goto("/preview-login");
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await page.waitForURL((url) => url.pathname === "/");
    // Let the home page finish its own queries, or leaving it mid-fetch logs
    // tRPC "Failed to fetch" errors that have nothing to do with sharing.
    await page.waitForLoadState("networkidle");
    await page.goto(`/card/${GOBLIN_GRENADE}`);
    const section = shareSection(page);
    const url = await cardUrl(page);
    await section.getByRole("button", { name: /Copy link/ }).click();
    await expect(section.getByRole("button", { name: /Copied!/ })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    expect(problems).toEqual([]);
  });
}
