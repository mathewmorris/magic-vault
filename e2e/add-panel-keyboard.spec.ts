import { test, expect, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";

// The add panels sit on top of a phone's keyboard (Mat, issue 171: "The input
// jumps around and I can't see what I'm typing"). A test browser has no
// on-screen keyboard, so this one stands in for Safari's visualViewport: it
// says the keyboard covers the bottom of the screen, and that Safari slid
// the screen down the page to show the search box, the way an iPhone does.
// A grey box marks where the keyboard would be in the screenshots.
//
// Runs on each preview (look-check.yml) as Casey. E2E_LOOK_SHOTS=1 prints
// screenshots as E2E_IMAGE lines and E2E_SHOTS=<dir> saves them.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
/** About an iPhone 15's keyboard with its suggestion bar. */
const KEYBOARD = 336;

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

/** Calls a tRPC procedure as the signed-in user (superjson wire format). */
async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

/** Swaps in a visualViewport the test can move, before the app loads. */
async function fakeKeyboardScreen(page: Page) {
  await page.addInitScript(() => {
    const screen = new EventTarget() as EventTarget & Record<string, number>;
    screen.offsetLeft = 0;
    screen.pageLeft = 0;
    screen.pageTop = 0;
    screen.scale = 1;
    Object.defineProperty(screen, "width", { get: () => window.innerWidth });
    screen.height = window.innerHeight;
    screen.offsetTop = 0;
    Object.defineProperty(window, "visualViewport", { value: screen, configurable: true });
    (window as unknown as { __keyboard: (covers: number, slid: number) => void }).__keyboard = (covers, slid) => {
      // What shows: the screen above the keyboard, starting slid pixels down the page.
      screen.height = window.innerHeight - covers;
      screen.offsetTop = slid;
      screen.dispatchEvent(new Event("resize"));
      screen.dispatchEvent(new Event("scroll"));
      let mark = document.getElementById("e2e-keyboard");
      if (!mark) {
        mark = document.createElement("div");
        mark.id = "e2e-keyboard";
        mark.textContent = "keyboard";
        mark.style.cssText =
          "position:fixed;left:0;right:0;z-index:9999;pointer-events:none;background:rgba(120,120,130,.85);color:#fff;font:600 16px sans-serif;display:flex;align-items:center;justify-content:center";
        document.body.appendChild(mark);
      }
      mark.style.bottom = "0";
      // In the page's own frame the keyboard now hides only what's under the slid screen.
      mark.style.height = `${Math.max(0, covers - slid)}px`;
      mark.style.display = covers > 0 ? "flex" : "none";
    };
  });
}

async function keyboard(page: Page, covers: number, slid = 0) {
  await page.evaluate(([c, s]) => (window as unknown as { __keyboard: (c: number, s: number) => void }).__keyboard(c!, s!), [
    covers,
    slid,
  ]);
  await page.waitForTimeout(150);
}

/** Where the sheet and its search box are, against the top of the keyboard. */
async function placement(page: Page, covers: number, slid: number) {
  return page.evaluate(
    ([c, s]) => {
      const sheet = document.querySelector('aside[aria-label="Add cards"]');
      const box = sheet?.querySelector('input[aria-label="Card name"]');
      const keyboardTop = window.innerHeight - c! + s!;
      return {
        keyboardTop,
        sheetBottom: Math.round(sheet?.getBoundingClientRect().bottom ?? -1),
        sheetTop: Math.round(sheet?.getBoundingClientRect().top ?? -1),
        boxBottom: Math.round(box?.getBoundingClientRect().bottom ?? -1),
        // What the screen shows starts slid pixels down the page.
        showingTop: s!,
      };
    },
    [covers, slid],
  );
}

async function expectAboveKeyboard(page: Page, where: string, covers: number, slid = 0) {
  const at = await placement(page, covers, slid);
  console.log(`KEYBOARD ${where}: ${JSON.stringify(at)}`);
  expect(Math.abs(at.sheetBottom - at.keyboardTop), `${where}: sheet sits on the keyboard`).toBeLessThanOrEqual(1);
  expect(at.sheetTop, `${where}: sheet's top shows`).toBeGreaterThanOrEqual(at.showingTop);
  expect(at.boxBottom, `${where}: search box above the keyboard`).toBeLessThan(at.keyboardTop);
}

test("the add panels sit on top of the keyboard", async ({ page }) => {
  test.slow();
  const problems = watchPage(page);
  const probes = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) probes.add(response.url());
  });
  await fakeKeyboardScreen(page);
  await signIn(page, "Casey");

  const deck = await trpc<{ id: string }>(page, "deck.create", { name: "E2E keyboard add", format: "standard" });
  try {
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: "Add cards", exact: true }).first().click();
    const panel = page.getByRole("complementary", { name: "Add cards" });
    const box = panel.getByLabel("Card name", { exact: true });
    await expect(box).toBeVisible();

    // Keyboard up, then Safari slides the screen 120px down the page to show the box.
    await keyboard(page, KEYBOARD);
    await expectAboveKeyboard(page, "deck, keyboard up", KEYBOARD);
    await keyboard(page, KEYBOARD, 120);
    await expectAboveKeyboard(page, "deck, screen slid", KEYBOARD, 120);
    await keyboard(page, KEYBOARD);
    await box.pressSequentially("Sivan", { delay: 120 });
    await expect(panel.getByRole("list", { name: "Card names" })).toBeVisible({ timeout: 15_000 });
    await expectAboveKeyboard(page, "deck, typed Sivan", KEYBOARD);
    await shot(page, "keyboard-deck-add-typed");

    // Keyboard down: back to its usual three quarters of the screen.
    await keyboard(page, 0);
    const down = await placement(page, 0, 0);
    expect(Math.abs(down.sheetBottom - down.keyboardTop)).toBeLessThanOrEqual(1);
    expect(down.sheetTop).toBeLessThan(852 * 0.3);
    await shot(page, "keyboard-deck-add-down");
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }

  const collection = await trpc<{ id: string }>(page, "collection.create", { name: "E2E keyboard add", cards: [] });
  try {
    await page.goto(`/collection/${collection.id}`);
    await page.getByRole("button", { name: /Add cards/ }).first().click();
    const panel = page.getByRole("complementary", { name: "Add cards" });
    const box = panel.getByLabel("Card name", { exact: true });
    await expect(box).toBeVisible();
    await keyboard(page, KEYBOARD);
    await box.pressSequentially("Sivan", { delay: 120 });
    await expect(panel.getByRole("list", { name: "Card names" })).toBeVisible({ timeout: 15_000 });
    await expectAboveKeyboard(page, "collection, typed Sivan", KEYBOARD);
    await shot(page, "keyboard-collection-add-typed");
  } finally {
    await trpc(page, "collection.softDelete", { collectionId: collection.id });
    await trpc(page, "collection.destroy", { collectionId: collection.id });
  }

  const real = problems.filter(
    (problem) => ![...probes].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)),
  );
  expect(real).toEqual([]);
});
