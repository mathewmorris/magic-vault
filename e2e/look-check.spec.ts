import { test, expect, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// Look check: drives a deployed preview (E2E_BASE_URL) as each preview test
// user and walks the main pages, so a new look is checked on the real build
// before anyone is pointed at it. Every page must load with no errors, no
// failed requests, no broken images in view, the look's fonts loaded and dark
// mode on. Run by .github/workflows/look-check.yml on each preview deploy.
//
// E2E_LOOK_SHOTS=1 prints screenshots to the log as E2E_IMAGE lines
// (name, then a data URL) and E2E_SHOTS=<dir> saves them as files.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
// The scan page asks for a camera; Chromium's stand-in camera answers it.
test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["camera"],
});

/** Logs the details of any 4xx/5xx the page gets, to help explain a failure. */
function logBadResponses(page: Page) {
  page.on("response", async (response) => {
    if (response.status() < 400) return;
    const request = response.request();
    const headers = await request.allHeaders().catch(() => ({}));
    const body = await response.text().catch(() => "");
    console.log(
      `BAD_RESPONSE ${response.status()} ${request.method()} ${response.url()} type=${request.resourceType()} ` +
        `headers=${JSON.stringify(headers)} body=${body.slice(0, 300).replace(/\s+/g, " ")}`,
    );
  });
}

/**
 * Something on Vercel previews sends a bare OPTIONS fetch to "/" on every
 * page and gets 400 back (empty body, not from our code). It changes nothing
 * on screen, so it isn't counted. Any other 4xx/5xx still fails the check.
 */
const optionsProbes = new WeakMap<Page, Set<string>>();

function trackOptionsProbes(page: Page) {
  const urls = new Set<string>();
  optionsProbes.set(page, urls);
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) urls.add(response.url());
  });
}

function realProblems(page: Page, problems: string[]) {
  const urls = optionsProbes.get(page) ?? new Set<string>();
  return problems.filter(
    (problem) => ![...urls].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)),
  );
}

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS && !PRINT_SHOTS) return;
  // Wait for data to show, so shots aren't of a spinner or a loading line.
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.locator('[role="status"]:has(.animate-spin)')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText(/^Loading\b/)).toHaveCount(0, { timeout: 20_000 });
  const image = await page.screenshot({
    fullPage,
    type: "jpeg",
    quality: 82,
    ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}),
  });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

/** The page is fully in: no problems so far, images in view loaded, fonts loaded, dark on. */
async function expectLooksRight(page: Page, problems: string[], where: string) {
  await page.waitForLoadState("networkidle");
  expect(await brokenImagesInView(page), `broken images on ${where}`).toEqual([]);
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family);
  });
  expect(fonts.length, `no web fonts loaded on ${where}`).toBeGreaterThan(0);
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator(".look-wordmark")).toBeVisible();
  expect(realProblems(page, problems), `problems on ${where}`).toEqual([]);
}

async function visit(page: Page, problems: string[], path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `status for ${path}`).toBeLessThan(400);
  await expectLooksRight(page, problems, path);
}

test("signed out: home, about and search", async ({ page }) => {
  const problems = watchPage(page);
  logBadResponses(page);
  trackOptionsProbes(page);
  await visit(page, problems, "/");
  await shot(page, "signed-out-home", true);
  await visit(page, problems, "/about");
  await visit(page, problems, "/search?q=lightning");
  await shot(page, "signed-out-search");
});

test("Nova: empty dashboard, search, a card, scan and settings", async ({ page }) => {
  const problems = watchPage(page);
  logBadResponses(page);
  trackOptionsProbes(page);
  await signIn(page, "Nova");
  await expectLooksRight(page, problems, "Nova home");
  await shot(page, "nova-home");

  await visit(page, problems, "/search?q=goblin");
  await page.locator('a[href^="/card/"]').first().click();
  await page.waitForURL(/\/card\//);
  await expectLooksRight(page, problems, "card page");
  await shot(page, "card-page");

  await visit(page, problems, "/collections");
  await visit(page, problems, "/decks");
  await visit(page, problems, "/settings");
  await shot(page, "settings");
  await visit(page, problems, "/scan");
  await shot(page, "scan");
});

test("Casey: dashboard and a full collection", async ({ page }) => {
  const problems = watchPage(page);
  logBadResponses(page);
  trackOptionsProbes(page);
  await signIn(page, "Casey");
  await expectLooksRight(page, problems, "Casey home");
  await shot(page, "casey-home");

  await visit(page, problems, "/collections");
  await shot(page, "collections");
  await page.locator('a[href^="/collection/"]:not([href^="/collection/create"])').first().click();
  await page.waitForURL(/\/collection\//);
  await expectLooksRight(page, problems, "collection page");
  await shot(page, "collection");
});

test("Dana: decks list and a deck", async ({ page }) => {
  const problems = watchPage(page);
  logBadResponses(page);
  trackOptionsProbes(page);
  await signIn(page, "Dana");
  await expectLooksRight(page, problems, "Dana home");

  await visit(page, problems, "/decks");
  await shot(page, "decks");
  await page.locator('a[href^="/deck/"]:not([href^="/deck/create"])').first().click();
  await page.waitForURL(/\/deck\//);
  await expectLooksRight(page, problems, "deck page");
  await shot(page, "deck");
});

test("Vic: dashboard, collections and decks", async ({ page }) => {
  const problems = watchPage(page);
  logBadResponses(page);
  trackOptionsProbes(page);
  await signIn(page, "Vic");
  await expectLooksRight(page, problems, "Vic home");
  await shot(page, "vic-home");
  await visit(page, problems, "/collections");
  await visit(page, problems, "/decks");
});

/** Nothing sticks out past the right edge of a phone screen. */
async function expectNoSideScroll(page: Page, where: string) {
  const wide = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        const style = getComputedStyle(el);
        if (style.position === "fixed" || style.visibility === "hidden") return false;
        return box.right > width + 1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 4).join(".")}`);
    return { scroll: document.documentElement.scrollWidth, width, out };
  });
  expect(wide.scroll, `sideways scroll on ${where} (${wide.out.join(", ")})`).toBeLessThanOrEqual(wide.width + 1);
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("phone: signed out home", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await visit(page, problems, "/");
    await expectNoSideScroll(page, "/");
    await shot(page, "phone-signed-out-home", true);
  });

  test("phone: Casey's dashboard, collection, card, decks and scan", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await signIn(page, "Casey");
    await expectLooksRight(page, problems, "Casey home");
    await expectNoSideScroll(page, "Casey home");
    await shot(page, "phone-home");

    await visit(page, problems, "/collections");
    await expectNoSideScroll(page, "/collections");
    await page.locator('a[href^="/collection/"]:not([href^="/collection/create"])').first().click();
    await page.waitForURL(/\/collection\//);
    await expectLooksRight(page, problems, "collection page");
    await expectNoSideScroll(page, "collection page");
    await shot(page, "phone-collection");

    await visit(page, problems, "/search?q=goblin");
    await expectNoSideScroll(page, "search");
    await page.locator('a[href^="/card/"]').first().click();
    await page.waitForURL(/\/card\//);
    await expectLooksRight(page, problems, "card page");
    await expectNoSideScroll(page, "card page");
    await shot(page, "phone-card");

    await visit(page, problems, "/decks");
    await expectNoSideScroll(page, "/decks");
    await visit(page, problems, "/scan");
    await expectNoSideScroll(page, "/scan");
    await shot(page, "phone-scan");
  });

  test("phone: Dana's deck", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await signIn(page, "Dana");
    await visit(page, problems, "/decks");
    await page.locator('a[href^="/deck/"]:not([href^="/deck/create"])').first().click();
    await page.waitForURL(/\/deck\//);
    await expectLooksRight(page, problems, "deck page");
    await expectNoSideScroll(page, "deck page");
    await shot(page, "phone-deck");
  });
});
