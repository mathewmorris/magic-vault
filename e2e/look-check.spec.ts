import { test, expect, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";
import {
  DEFAULT_THEME,
  MODE_COOKIE,
  THEMES,
  THEME_COOKIE,
  type Mode,
  type ThemeId,
} from "../src/utils/theme/themes";

/**
 * Dana's first seeded deck. Other specs (deck-card-views) make throwaway
 * "E2E ..." decks as Dana on the same preview database, sometimes at the
 * same moment, so those are skipped.
 */
function seededDeck(page: Page) {
  return page
    .locator('a[href^="/deck/"]:not([href^="/deck/create"])')
    .filter({ hasNotText: /\bE2E\b/ })
    .first();
}

// Look check: drives the built app as each preview test user and walks the
// main pages, so a new look is checked before anyone is pointed at it. Every page must load with no errors, no
// failed requests, no broken images in view, the look's fonts loaded and the
// dark: classes on (light mode flips their colors through the Late Shift package). Run by .github/workflows/look-check.yml on GitHub's machines,
// and a few of these walks on the real preview by preview-check.yml.
//
// Every walk runs once per look (Open Late, Phosphor, Lamplight) in dark mode,
// with the look picked by its cookie, then a shorter walk per look in light
// mode, plus walks through the switcher and the dark/light button.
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
    const headers = await request.allHeaders().catch((): Record<string, string> => ({}));
    // The log is public, and the cookies hold CI's pass to the preview.
    delete headers.cookie;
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

/** The look and mode a test asked for, so each page can be checked against it. */
const expectedLook = new WeakMap<Page, { look: ThemeId; mode: Mode }>();

/** Scrolls so the Main deck heading sits just under the sticky header, for shots of the cards. */
async function showMainDeck(page: Page) {
  // Park the pointer first, or a card that scrolls under it pops out over the shot.
  await page.mouse.move(0, 0);
  await page.getByRole("heading", { name: /^Main deck/ }).evaluate((heading) => {
    heading.scrollIntoView({ block: "start" });
    window.scrollBy(0, -140);
  });
  // Cards load as they scroll into view; wait for the ones on screen, then for their fade-in.
  await page.waitForFunction(
    () =>
      [...document.images]
        .filter((img) => {
          const box = img.getBoundingClientRect();
          return box.bottom > 0 && box.top < window.innerHeight && box.width > 0;
        })
        .every((img) => img.complete),
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(600);
}

/** Fails when anything in a board runs past the board's right edge, like list rows too wide for their column. */
async function expectInsideBoard(page: Page, board: string) {
  const sticking = await page.getByRole("region", { name: board, exact: true }).evaluate((section) => {
    const edge = section.getBoundingClientRect().right + 1;
    return [...section.querySelectorAll("li")]
      .filter((item) => item.getBoundingClientRect().right > edge || item.scrollWidth > item.clientWidth + 1)
      .map((item) => item.textContent?.trim().slice(0, 40));
  });
  expect(sticking, `${board} rows past the edge`).toEqual([]);
}

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const look = await page.locator("html").getAttribute("data-theme");
  const mode = await page.locator("html").getAttribute("data-mode");
  if (look) name = `${look}-${mode ?? "dark"}-${name}`;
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
  const want = expectedLook.get(page);
  if (want) {
    await expect(page.locator("html"), `look on ${where}`).toHaveAttribute("data-theme", want.look);
    await expect(page.locator("html"), `mode on ${where}`).toHaveAttribute("data-mode", want.mode);
    // The page has to actually look light or dark, not just say so: the main
    // background and the nav both follow the mode.
    const shades = await page.evaluate(() => {
      const light = (el: Element | null) => {
        if (!el) return -1;
        const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
        if (!m) return -1;
        const [r, g, b] = m.map(Number);
        return (0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)) / 255;
      };
      return { main: light(document.querySelector("main")), nav: light(document.querySelector("nav")) };
    });
    for (const [part, shade] of Object.entries(shades)) {
      if (want.mode === "light") expect(shade, `${part} background is light on ${where}`).toBeGreaterThan(0.6);
      else expect(shade, `${part} background is dark on ${where}`).toBeLessThan(0.35);
    }
  }
  await expect(page.locator(".ls-wordmark")).toBeVisible();
  expect(realProblems(page, problems), `problems on ${where}`).toEqual([]);
}

async function visit(page: Page, problems: string[], path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `status for ${path}`).toBeLessThan(400);
  await expectLooksRight(page, problems, path);
}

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

/** Picks a look and mode by their cookies before the test opens any page. */
async function useLook(page: Page, look: ThemeId, mode: Mode = "dark") {
  const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([
    { name: THEME_COOKIE, value: look, url: base },
    { name: MODE_COOKIE, value: mode, url: base },
  ]);
  expectedLook.set(page, { look, mode });
}

for (const { id: look, name } of THEMES) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => {
      await useLook(page, look);
    });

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
      // Six or seven page loads against a remote preview: these ran 20 to 30s
      // on the default 30s budget and timed out when the preview was cold.
      test.slow();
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
      await seededDeck(page).click();
      await page.waitForURL(/\/deck\//);
      await expectLooksRight(page, problems, "deck page");
      await shot(page, "deck");

      // Dana's full 100-card Commander deck, added to her on sign-in.
      // Its id is topUpDeckId("preview-user-deckbuilder", "Muldrotha Graveyard Value").
      await visit(page, problems, "/deck/preview-user-deckbuilder--muldrotha-graveyard-value");
      await expect(page.getByRole("heading", { name: "Muldrotha Graveyard Value" })).toBeVisible();
      const views = page.getByRole("group", { name: "View" });
      await views.getByRole("button", { name: "Cards", exact: true }).click();
      await expect(page.getByRole("img", { name: /^Muldrotha, the Gravetide/ }).first()).toBeVisible();
      await expectLooksRight(page, problems, "full deck, cards");
      await shot(page, "full-deck-cards");
      await views.getByRole("button", { name: "List", exact: true }).click();
      // The commander stays a whole card in the left column; the rest are rows in columns.
      const preview = page.getByRole("complementary", { name: "Card preview" });
      await expect(preview.getByRole("img", { name: /^Muldrotha, the Gravetide/ })).toBeVisible();
      const solRing = page.getByRole("link", { name: "Sol Ring", exact: true });
      await expect(solRing).toBeVisible();
      await expectLooksRight(page, problems, "full deck, list");
      await page.getByRole("heading", { name: /^Main deck/ }).scrollIntoViewIfNeeded();
      await expectInsideBoard(page, "Main deck");
      await shot(page, "full-deck-list");
      // Hovering a row shows that card beside the commander.
      await solRing.hover();
      const peeked = preview.getByRole("tooltip", { name: "Sol Ring card" }).getByRole("img", { name: "Sol Ring" });
      await expect(peeked).toBeVisible();
      // Wait out the fade-in from the card back so the shot shows the card.
      await expect(peeked).toHaveCSS("opacity", "1");
      await expectLooksRight(page, problems, "full deck, list hover");
      await shot(page, "full-deck-list-hover");
      await page.mouse.move(0, 0);
      // Each row's edit controls sit behind a small menu.
      await page.getByRole("button", { name: "Edit Sol Ring (Main deck)" }).click();
      await expect(page.getByRole("button", { name: "Add one Sol Ring (Main deck)" })).toBeVisible();
      await shot(page, "full-deck-list-menu");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Add one Sol Ring (Main deck)" })).toHaveCount(0);

      // Foil marker (issue 153): mark Sol Ring foil from its menu, check the
      // mark sticks after a reload, then put it back. Only in one look, since
      // the looks run at once on the same deck.
      if (look === DEFAULT_THEME) {
        const solRingRow = page.locator("li").filter({ has: solRing });
        const pickFinish = async (finish: "Foil" | "Not foil") => {
          await page.getByRole("button", { name: "Edit Sol Ring (Main deck)" }).click();
          const finishes = page.getByRole("group", { name: "Sol Ring (Main deck) finish" });
          await expect(finishes.getByRole("button", { name: "Etched" })).toHaveCount(0);
          await finishes.getByRole("button", { name: finish, exact: true }).click();
          await page.waitForLoadState("networkidle").catch(() => {});
        };
        const foilMark = solRingRow.getByLabel("Sol Ring (Main deck) is foil");
        try {
          await pickFinish("Foil");
          await expect(foilMark).toBeVisible();
          await page.reload();
          await expect(foilMark).toBeVisible();
          await expectLooksRight(page, problems, "full deck, list, foil");
          // Sol Ring sits low in the Artifacts group, so centre its row for the shot.
          await solRing.evaluate((link) => link.scrollIntoView({ block: "center" }));
          await page.mouse.move(0, 0);
          await shot(page, "full-deck-list-foil");
          await page.getByRole("button", { name: "Edit Sol Ring (Main deck)" }).click();
          await expect(
            page.getByRole("group", { name: "Sol Ring (Main deck) finish" }).getByRole("button", { name: "Foil", exact: true }),
          ).toHaveAttribute("aria-pressed", "true");
          await shot(page, "full-deck-list-foil-menu");
          await page.keyboard.press("Escape");
        } finally {
          // Leave the shared preview deck as it was.
          if ((await foilMark.count()) > 0) await pickFinish("Not foil");
        }
        await expect(foilMark).toHaveCount(0);
        await page.reload();
        await expect(solRing).toBeVisible();
        await expect(foilMark).toHaveCount(0);
      }
      // Stacked view (issue 153): overlapped cards by type, with the type list beside them.
      await views.getByRole("button", { name: "Stacked", exact: true }).click();
      const artifacts = page.getByRole("list", { name: "Artifacts" }).first();
      const stackedSolRing = artifacts.getByRole("link", { name: "Sol Ring", exact: true });
      await expect(stackedSolRing).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Card types" })).toBeVisible();
      await showMainDeck(page);
      await expectLooksRight(page, problems, "full deck, stacked");
      await shot(page, "full-deck-stacked");
      // Only the top strip of a stacked card shows, so hover there.
      await stackedSolRing.hover({ position: { x: 24, y: 8 } });
      const stackPeek = page.getByRole("tooltip", { name: "Sol Ring card" }).getByRole("img", { name: "Sol Ring" });
      await expect(stackPeek).toBeVisible();
      await expect(stackPeek).toHaveCSS("opacity", "1");
      await shot(page, "full-deck-stacked-hover");
      await page.mouse.move(0, 0);
      // The type list jumps to a type.
      await page.getByRole("navigation", { name: "Card types" }).getByRole("button", { name: /^Lands/ }).click();
      await expect(page.getByRole("list", { name: "Lands" }).first()).toBeInViewport();
      await shot(page, "full-deck-stacked-lands");
      // The main deck folds shut from its heading, leaving the commander.
      await page.evaluate(() => window.scrollTo(0, 0));
      const mainToggle = page.getByRole("button", { name: /^Main deck/ });
      await mainToggle.click();
      await expect(mainToggle).toHaveAttribute("aria-expanded", "false");
      await expect(stackedSolRing).toBeHidden();
      await shot(page, "full-deck-folded");
      await mainToggle.click();
      await expect(stackedSolRing).toBeVisible();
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
        // Six or seven page loads against a remote preview: these ran 20 to 30s
        // on the default 30s budget and timed out when the preview was cold.
        test.slow();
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
        await seededDeck(page).click();
        await page.waitForURL(/\/deck\//);
        await expectLooksRight(page, problems, "deck page");
        await expectNoSideScroll(page, "deck page");
        await shot(page, "phone-deck");

        // The full Commander deck's List view: commander card on top, then one column of rows.
        await visit(page, problems, "/deck/preview-user-deckbuilder--muldrotha-graveyard-value");
        await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List", exact: true }).click();
        await expect(page.locator('img[alt="Muldrotha, the Gravetide"]:visible')).toHaveCount(1);
        await expect(page.getByRole("link", { name: "Sol Ring", exact: true })).toBeVisible();
        await expectLooksRight(page, problems, "phone full deck, list");
        await expectNoSideScroll(page, "phone full deck, list");
        await shot(page, "phone-full-deck-list");

        // Stacked view on a phone: two stacks across, nothing off the side.
        await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Stacked", exact: true }).click();
        await expect(
          page.getByRole("list", { name: "Artifacts" }).first().getByRole("link", { name: "Sol Ring", exact: true }),
        ).toBeVisible();
        await showMainDeck(page);
        await expectLooksRight(page, problems, "phone full deck, stacked");
        await expectNoSideScroll(page, "phone full deck, stacked");
        await shot(page, "phone-full-deck-stacked");
      });
    });
  });
}

// Light mode: a shorter walk per look, enough to see every kind of page.
for (const { id: look, name } of THEMES) {
  test.describe(`${name} light`, () => {
    test.beforeEach(async ({ page }) => {
      await useLook(page, look, "light");
    });

    test("light: signed out home and search", async ({ page }) => {
      const problems = watchPage(page);
      logBadResponses(page);
      trackOptionsProbes(page);
      await visit(page, problems, "/");
      await shot(page, "signed-out-home", true);
      await visit(page, problems, "/search?q=lightning");
      await shot(page, "signed-out-search");
    });

    test("light: Casey's dashboard, a collection and a card", async ({ page }) => {
      const problems = watchPage(page);
      logBadResponses(page);
      trackOptionsProbes(page);
      await signIn(page, "Casey");
      await expectLooksRight(page, problems, "Casey home");
      await shot(page, "casey-home");
      await visit(page, problems, "/collections");
      await page.locator('a[href^="/collection/"]:not([href^="/collection/create"])').first().click();
      await page.waitForURL(/\/collection\//);
      await expectLooksRight(page, problems, "collection page");
      await shot(page, "collection");
      await visit(page, problems, "/search?q=goblin");
      await page.locator('a[href^="/card/"]').first().click();
      await page.waitForURL(/\/card\//);
      await expectLooksRight(page, problems, "card page");
      await shot(page, "card-page");
    });

    test("light: Dana's deck and settings", async ({ page }) => {
      const problems = watchPage(page);
      logBadResponses(page);
      trackOptionsProbes(page);
      await signIn(page, "Dana");
      await visit(page, problems, "/decks");
      await seededDeck(page).click();
      await page.waitForURL(/\/deck\//);
      await expectLooksRight(page, problems, "deck page");
      await shot(page, "deck");
      await visit(page, problems, "/settings");
      await shot(page, "settings");
    });

    test.describe("phone", () => {
      test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

      test("light phone: Casey's dashboard", async ({ page }) => {
        const problems = watchPage(page);
        logBadResponses(page);
        trackOptionsProbes(page);
        await signIn(page, "Casey");
        await expectLooksRight(page, problems, "Casey home");
        await expectNoSideScroll(page, "Casey home");
        await shot(page, "phone-home");
      });
    });
  });
}

test.describe("dark and light", () => {
  test("follows the device until picked, then remembers the pick", async ({ browser }) => {
    const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
    for (const scheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ baseURL: base, colorScheme: scheme });
      const page = await context.newPage();
      await signIn(page, "Casey");
      await expect(page.locator("html")).toHaveAttribute("data-mode", scheme);
      await context.close();
    }
  });

  test("the button flips the mode right away and it sticks", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await useLook(page, DEFAULT_THEME, "dark");
    await signIn(page, "Casey");
    const html = page.locator("html");
    const toggle = page.getByRole("button", { name: "Light mode" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(html).toHaveAttribute("data-mode", "light");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(300);
    const nav = await page.locator("nav").first().screenshot({ type: "jpeg", quality: 82 });
    if (PRINT_SHOTS) console.log(`E2E_IMAGE mode-toggle-light data:image/jpeg;base64,${nav.toString("base64")}`);

    expectedLook.set(page, { look: DEFAULT_THEME, mode: "light" });
    await page.reload();
    await expect(html).toHaveAttribute("data-mode", "light");
    await visit(page, problems, "/collections");

    await page.getByRole("button", { name: "Light mode" }).click();
    await expect(html).toHaveAttribute("data-mode", "dark");
  });
});

test.describe("Select user", () => {
  test("switches from Vic to Casey without signing out, then browses signed out", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await useLook(page, DEFAULT_THEME);
    const selectUser = page.getByRole("button", { name: "Select user", exact: true });
    const whoAmI = async () =>
      ((await (await page.request.get("/api/auth/session")).json()) as { user?: { name?: string } }).user?.name;

    await signIn(page, "Vic");
    expect(await whoAmI()).toBe("Vic Vintage");
    await expect(page.getByRole("button", { name: /^Sign (in|out)$/ })).toHaveCount(0);
    await shot(page, "select-user-header");

    await selectUser.click();
    await page.waitForURL((url) => url.pathname === "/preview-login");
    await expectLooksRight(page, problems, "picker");
    await shot(page, "select-user-picker");
    await page.getByRole("button", { name: "Sign in as Casey" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    expect(await whoAmI()).toBe("Casey Collector");

    await selectUser.click();
    await page.waitForURL((url) => url.pathname === "/preview-login");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Browse signed out" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    expect(await whoAmI()).toBeUndefined();
    await expect(selectUser).toBeVisible();
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("header and picker fit", async ({ page }) => {
      await useLook(page, DEFAULT_THEME);
      await signIn(page, "Vic");
      await expectNoSideScroll(page, "Vic home");
      await shot(page, "phone-select-user-header");
      await page.getByRole("button", { name: "Select user", exact: true }).tap();
      await page.waitForURL((url) => url.pathname === "/preview-login");
      await expectNoSideScroll(page, "picker");
      await shot(page, "phone-select-user-picker", true);
    });
  });
});

test.describe("switcher", () => {
  test("is in the nav, switches the look right away and remembers it", async ({ page }) => {
    const problems = watchPage(page);
    logBadResponses(page);
    trackOptionsProbes(page);
    await signIn(page, "Casey");
    const html = page.locator("html");
    const switcher = page.getByRole("radiogroup", { name: "Look" });
    await expect(switcher).toBeVisible();
    await expect(html).toHaveAttribute("data-theme", DEFAULT_THEME);
    await expect(switcher.getByRole("radio", { name: "Open Late look" })).toHaveAttribute("aria-checked", "true");
    await shot(page, "switcher", false);

    for (const { id, name } of THEMES) {
      await switcher.getByRole("radio", { name: `${name} look` }).click();
      await expect(html).toHaveAttribute("data-theme", id);
      await expect(switcher.getByRole("radio", { name: `${name} look` })).toHaveAttribute("aria-checked", "true");
      await page.waitForTimeout(300);
      const nav = await page.locator("nav").first().screenshot({ type: "jpeg", quality: 82 });
      if (PRINT_SHOTS) console.log(`E2E_IMAGE switcher-nav-${id} data:image/jpeg;base64,${nav.toString("base64")}`);
    }

    // The last pick sticks after a reload and on other pages.
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "lamplight");
    await visit(page, problems, "/collections");
    await expect(html).toHaveAttribute("data-theme", "lamplight");

    // Arrow keys move between looks too.
    await switcher.getByRole("radio", { name: "Lamplight look" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(html).toHaveAttribute("data-theme", "open-late");
    await page.keyboard.press("ArrowLeft");
    await expect(html).toHaveAttribute("data-theme", "lamplight");
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("fits on a phone", async ({ page }) => {
      await signIn(page, "Casey");
      const switcher = page.getByRole("radiogroup", { name: "Look" });
      await expect(switcher).toBeVisible();
      await switcher.getByRole("radio", { name: "Phosphor look" }).tap();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "phosphor");
      await expectNoSideScroll(page, "home with the switcher");
      await shot(page, "phone-switcher");
    });
  });
});
