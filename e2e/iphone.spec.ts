import { test, expect, devices, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";

// Mat's phone notes (PR 172, Dec 16; issue 171), checked in Safari's engine
// (Playwright's WebKit) made to look like an iPhone 15, because Chromium
// hides two of them: it keeps the row you tapped in place by itself (scroll
// anchoring), and it never zooms in on a small text box.
//
// 1. The app fits the screen: no page scrolls sideways or starts zoomed in.
// 2. The add panel's search box holds still while you type ("Sivan") and the
//    results come and go.
// 3. "+" on a deck card keeps the card, and the cards around it, where they
//    were, so the next tap doesn't land on a card image.
//
// Runs on each PR (look-check.yml, "iPhone check") as the preview test
// users. E2E_LOOK_SHOTS=1 prints screenshots as E2E_IMAGE lines and
// E2E_SHOTS=<dir> saves them. Every measurement is printed as an IPHONE line,
// so a run shows how far things moved even when it passes.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

const iphone = { ...devices["iPhone 15"] } as Partial<(typeof devices)[string]>;
delete iphone.defaultBrowserType;
test.use(iphone);

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "webkit", "Safari's engine only (run with --project=webkit)");
});

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  await page.waitForLoadState("networkidle").catch(() => {});
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

function note(what: string, value: unknown) {
  console.log(`IPHONE ${what}: ${JSON.stringify(value)}`);
}

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

/** Vercel previews' bare OPTIONS probe to "/" answers 400; it isn't our code (see look-check.spec.ts). */
function watch(page: Page) {
  const problems = watchPage(page);
  const probes = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) probes.add(response.url());
  });
  return () =>
    problems.filter((problem) => ![...probes].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)));
}

/** Calls a tRPC procedure as the signed-in user (superjson wire format). */
async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

/** The page fits the phone: nothing past the right edge, not zoomed, and no text box small enough for Safari to zoom in on. */
async function expectFits(page: Page, where: string) {
  await page.waitForLoadState("networkidle").catch(() => {});
  const fit = await page.evaluate(() => {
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
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 4).join(".")} ${Math.round(el.getBoundingClientRect().right)}`);
    const smallBoxes = [...document.querySelectorAll<HTMLElement>("input, select, textarea")]
      .filter((el) => {
        const type = el.getAttribute("type");
        if (type && ["checkbox", "radio", "range", "hidden", "file", "color"].includes(type)) return false;
        const box = el.getBoundingClientRect();
        return box.width > 0 && parseFloat(getComputedStyle(el).fontSize) < 16;
      })
      .map((el) => el.getAttribute("aria-label") ?? el.getAttribute("name") ?? el.tagName.toLowerCase());
    return {
      width,
      scroll: document.documentElement.scrollWidth,
      scale: window.visualViewport?.scale ?? 1,
      out,
      smallBoxes,
    };
  });
  note(`fit ${where}`, fit);
  expect.soft(fit.scroll, `sideways scroll on ${where} (${fit.out.join(", ")})`).toBeLessThanOrEqual(fit.width + 1);
  expect.soft(fit.scale, `zoomed on ${where}`).toBe(1);
  expect.soft(fit.smallBoxes, `text boxes under 16px on ${where} (Safari zooms in on them)`).toEqual([]);
}

/**
 * Starts recording where an element is, every frame, until the returned stop
 * function is called. Gives back how far its top moved (largest minus
 * smallest) and the tops seen.
 */
async function trackTop(page: Page, selector: string) {
  await page.evaluate((sel) => {
    const w = window as unknown as { __tops?: number[]; __track?: boolean };
    w.__tops = [];
    w.__track = true;
    const tick = () => {
      if (!w.__track) return;
      const el = document.querySelector(sel);
      if (el) w.__tops?.push(Math.round(el.getBoundingClientRect().top * 10) / 10);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, selector);
  return async () =>
    page.evaluate(() => {
      const w = window as unknown as { __tops?: number[]; __track?: boolean };
      w.__track = false;
      const tops = w.__tops ?? [];
      return { moved: tops.length ? Math.max(...tops) - Math.min(...tops) : 0, distinct: [...new Set(tops)].slice(0, 20) };
    });
}

/** Types a name the way a thumb does, a letter at a time, and waits for the results. */
async function typeSlowly(page: Page, box: ReturnType<Page["getByLabel"]>, text: string) {
  await box.click();
  await box.pressSequentially(text, { delay: 140 });
  await page.waitForTimeout(1500);
  await page.waitForLoadState("networkidle").catch(() => {});
}

// Nova's long collection name pushed the home page 6px past the screen
// (Dec 22), which is what had Mat zooming out. Names differ per test user, so
// every user's home and lists get checked.
for (const user of ["Nova", "Casey", "Dana", "Vic"]) {
  test(`the app fits an iPhone screen as ${user}`, async ({ page }) => {
    test.slow();
    if (user === "Nova") {
      await page.goto("/");
      await expectFits(page, "signed-out home");
    }
    await signIn(page, user);
    await expectFits(page, `${user} home`);
    await shot(page, `iphone-home-${user.toLowerCase()}`);
    await page.getByRole("region", { name: "Your collections" }).scrollIntoViewIfNeeded();
    await shot(page, `iphone-home-lists-${user.toLowerCase()}`);
    for (const path of ["/collections", "/decks"]) {
      await page.goto(path);
      await expectFits(page, `${user} ${path}`);
    }
    if (user !== "Nova") return;
    // The rest of the app, once.
    for (const path of ["/search?q=goblin", "/settings", "/about"]) {
      await page.goto(path);
      await expectFits(page, path);
    }
    await page.goto("/collections");
    const collection = page.locator('a[href^="/collection/"]:not([href^="/collection/create"])').first();
    if (await collection.count()) {
      await collection.click();
      await page.waitForURL(/\/collection\//);
      await expectFits(page, "collection page");
      await shot(page, "iphone-collection");
    }
    await page.goto("/search?q=goblin");
    await page.locator('a[href^="/card/"]').first().click();
    await page.waitForURL(/\/card\//);
    await expectFits(page, "card page");
    await shot(page, "iphone-card");
    await page.goto("/decks");
    const deck = page.locator('a[href^="/deck/"]:not([href^="/deck/create"])').filter({ hasNotText: /\bE2E\b/ }).first();
    if (await deck.count()) {
      await deck.click();
      await page.waitForURL(/\/deck\//);
      await expectFits(page, "deck page");
      await shot(page, "iphone-deck");
    }
  });
}

test("the add panel's search box holds still while you type", async ({ page }) => {
  test.slow();
  const problems = watch(page);
  await signIn(page, "Casey");

  // A deck's add panel.
  const deck = await trpc<{ id: string }>(page, "deck.create", { name: "E2E iphone add", format: "standard" });
  try {
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: "Add cards", exact: true }).first().click();
    const panel = page.getByRole("complementary", { name: "Add cards" });
    const box = panel.getByLabel("Card name", { exact: true });
    await expect(box).toBeVisible();
    const stop = await trackTop(page, 'aside[aria-label="Add cards"] input[aria-label="Card name"]');
    await typeSlowly(page, box, "Sivan");
    const deckMoves = await stop();
    note("deck panel box while typing", deckMoves);
    await shot(page, "iphone-deck-add-typed");
    await expect(box).toHaveValue("Sivan");
    await expect(box).toBeInViewport();
    expect.soft(deckMoves.moved, "deck add box moved while typing").toBeLessThan(2);

    // Clear and type again: results go away and come back.
    const stop2 = await trackTop(page, 'aside[aria-label="Add cards"] input[aria-label="Card name"]');
    await box.fill("");
    await page.waitForTimeout(600);
    await typeSlowly(page, box, "Shivan Dragon");
    const deckMoves2 = await stop2();
    note("deck panel box, second search", deckMoves2);
    expect.soft(deckMoves2.moved, "deck add box moved on the second search").toBeLessThan(2);
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }

  // A collection's add panel.
  const collection = await trpc<{ id: string }>(page, "collection.create", { name: "E2E iphone add", cards: [] });
  try {
    await page.goto(`/collection/${collection.id}`);
    await page.getByRole("button", { name: /Add cards/ }).first().click();
    const panel = page.getByRole("complementary", { name: "Add cards" });
    const box = panel.getByLabel("Card name", { exact: true });
    await expect(box).toBeVisible();
    const stop = await trackTop(page, 'aside[aria-label="Add cards"] input[aria-label="Card name"]');
    await typeSlowly(page, box, "Sivan");
    const moves = await stop();
    note("collection panel box while typing", moves);
    await shot(page, "iphone-collection-add-typed");
    await expect(box).toHaveValue("Sivan");
    await expect(box).toBeInViewport();
    expect.soft(moves.moved, "collection add box moved while typing").toBeLessThan(2);
  } finally {
    await trpc(page, "collection.softDelete", { collectionId: collection.id });
    await trpc(page, "collection.destroy", { collectionId: collection.id });
  }
  expect(problems()).toEqual([]);
});

const PLUS_LIST = [
  "Deck",
  "1 Lightning Bolt",
  "1 Counterspell",
  "1 Llanowar Elves",
  "1 Shivan Dragon",
  "1 Birds of Paradise",
  "1 Sol Ring",
  "1 Thassa's Oracle",
].join("\n");

test("+ on a deck card keeps the cards where they were", async ({ page }) => {
  test.slow();
  const problems = watch(page);
  await signIn(page, "Dana");
  // Dana owns one Counterspell for this, so its badge goes from enough to a
  // shortfall as you tap (see runs below), whatever else is in the database.
  const input = encodeURIComponent(JSON.stringify({ json: { name: "Counterspell", limit: 20 } }));
  const found = (await (await page.request.get(`/api/trpc/card.search?input=${input}`)).json()) as {
    result: { data: { json: { items: { id: string; name: string }[] } } };
  };
  const counterspell = found.result.data.json.items.find((item) => item.name === "Counterspell");
  expect(counterspell, "Counterspell is in the database").toBeTruthy();
  const owned = await trpc<{ id: string }>(page, "collection.create", { name: "E2E iphone plus", cards: [counterspell!.id] });
  const deck = await trpc<{ id: string }>(page, "deck.create", { name: "E2E iphone plus", format: "standard" });
  try {
    await page.goto(`/deck/${deck.id}?import=1`);
    const importPanel = page.getByRole("region", { name: "Import a deck list" });
    await importPanel.getByLabel("Deck list").fill(PLUS_LIST);
    await importPanel.getByRole("button", { name: "Preview" }).click();
    await importPanel.getByRole("button", { name: /^Import \d+ cards?$/ }).click();
    await expect(page.getByRole("heading", { name: "Check the import" })).toBeHidden();
    await page.waitForLoadState("networkidle");

    const views = page.getByRole("group", { name: "View" });
    // Counterspell too: the test user owns fewer than the deck will want, so its
    // badge turns into a shortfall ("own 1 of 2 · add") as you tap, the case
    // Mat hit (1 of 4 owned). Dana owns no Thassa's Oracle: its pill and price
    // fit on one line at first, and used to need two once you wanted a second.
    // That one runs as wide as the narrowest iPhones (SE, 13 mini).
    const runs = [
      { view: "Cards", card: "Lightning Bolt" },
      { view: "Cards", card: "Counterspell", owned: "own 1 of 1" },
      { view: "Cards", card: "Thassa's Oracle", owned: "own 0 of 1", width: 375 },
      { view: "Art", card: "Lightning Bolt" },
      { view: "Art", card: "Thassa's Oracle", owned: "own 0 of 1" },
      { view: "List", card: "Lightning Bolt" },
    ];
    const screen = page.viewportSize()!;
    for (const { view, card, owned: pill, width } of runs) {
      await page.setViewportSize({ ...screen, width: width ?? screen.width });
      const viewButton = views.getByRole("button", { name: view, exact: true });
      if (!(await viewButton.count())) continue;
      await viewButton.click();
      await page.waitForTimeout(500);
      // The cards under and beside it are what a slipped thumb hits.
      const label = `${card} (Main deck)`;
      const inMenu = view === "List";
      const openMenu = async () => {
        if (!inMenu) return;
        const edit = page.getByRole("button", { name: `Edit ${label}` });
        if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
      };
      await openMenu();
      const plus = page.getByRole("button", { name: `Add one ${label}` }).first();
      // Scrolled the way a tap scrolls it, so the first tap doesn't move the page itself.
      await plus.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      const tile = page.locator('section[aria-label="Main deck"] li').filter({ has: page.getByRole("button", { name: `Add one ${label}` }) });
      if (pill) await expect(tile).toContainText(pill);
      const price = page.getByLabel(`${label} price`).first();
      const priceBefore = await price.boundingBox();
      const before = await plus.boundingBox();
      const header = await page.locator("header").first().boundingBox();
      const tops: number[] = [];
      const cardTops = async () =>
        page.evaluate(() =>
          [...document.querySelectorAll('section[aria-label="Main deck"] li')]
            .slice(0, 8)
            .map((li) => Math.round(li.getBoundingClientRect().top)),
        );
      const cardsBefore = await cardTops();
      for (let i = 0; i < 3; i++) {
        await openMenu();
        await plus.tap();
        await expect(page.getByLabel(`${label} count`).first()).toHaveText(String(2 + i), { timeout: 15_000 });
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(800);
        tops.push(Math.round(((await plus.boundingBox())?.y ?? 0) * 10) / 10);
      }
      const cardsAfter = await cardTops();
      const priceAfter = await price.boundingBox();
      const headerAfter = await page.locator("header").first().boundingBox();
      const result = {
        view,
        card,
        priceWidth: [priceBefore?.width, priceAfter?.width],
        plusBefore: before?.y,
        plusAfterEachTap: tops,
        headerHeight: [header?.height, headerAfter?.height],
        cardsBefore,
        cardsAfter,
      };
      note(`plus ${view} ${card}`, result);
      await shot(page, `iphone-deck-plus-${view.toLowerCase()}-${card.toLowerCase().replace(/\W+/g, "-")}`);
      if (inMenu) await page.keyboard.press("Escape");
      for (const top of tops) {
        expect.soft(Math.abs(top - (before?.y ?? 0)), `+ on ${card} moved on screen in ${view} view`).toBeLessThan(2);
      }
      // In a tile the price shares the pill's line, so it can't grow with the count.
      if (!inMenu) {
        expect.soft(Math.abs((priceAfter?.width ?? 0) - (priceBefore?.width ?? 0)), `price of ${card} got wider in ${view} view`).toBeLessThan(2);
      }
      cardsBefore.forEach((top, i) =>
        expect.soft(Math.abs((cardsAfter[i] ?? top) - top), `card ${i + 1} moved after + on ${card} in ${view} view`).toBeLessThan(2),
      );
      // Back to 1 for the next view.
      for (let i = 0; i < 3; i++) {
        await openMenu();
        await page.getByRole("button", { name: `Remove one ${label}` }).first().click();
        await expect(page.getByLabel(`${label} count`).first()).toHaveText(String(3 - i), { timeout: 15_000 });
      }
      if (inMenu) await page.keyboard.press("Escape");
    }
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
    await trpc(page, "collection.softDelete", { collectionId: owned.id });
    await trpc(page, "collection.destroy", { collectionId: owned.id });
  }
  expect(problems()).toEqual([]);
});
