import { test, expect, devices, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// The decks list, the new deck page and the deleted decks and collections
// pages, in a real browser, as each preview test user, on desktop and phone
// sizes. Makes its own decks and removes them again.
//
// E2E_SHOTS=<dir> saves screenshots there.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
}

async function expectAllLoaded(page: Page, problems: string[]) {
  await page.waitForLoadState("networkidle");
  expect(await brokenImagesInView(page)).toEqual([]);
  expect(problems).toEqual([]);
}

/** Calls a tRPC mutation as the signed-in user. Only for cleaning up after the test. */
async function mutate(page: Page, procedure: string, input: Record<string, string>) {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  return response.ok();
}

async function removeDeck(page: Page, deckId: string) {
  await mutate(page, "deck.softDelete", { deckId });
  await mutate(page, "deck.destroy", { deckId });
}

function deckIdFrom(page: Page): string {
  const id = new URL(page.url()).pathname.split("/").pop();
  if (!id || id === "create") throw new Error(`not on a deck page: ${page.url()}`);
  return id;
}

const tiles = (page: Page) => page.getByRole("list", { name: "Decks" }).locator("a[href^='/deck/']:not([href$='create'])");

/** The decks list and both deleted pages. */
async function browse(page: Page, user: string, size: string, problems: string[]) {
  await page.goto("/decks");
  await expect(page.getByRole("heading", { name: "Your decks" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New deck" }).first()).toHaveAttribute("href", "/deck/create");
  await expect(page.getByRole("link", { name: "Import a deck list" }).first()).toHaveAttribute(
    "href",
    "/deck/create?import=1",
  );
  // Nova starts with no decks. A deck left behind by a test running at the
  // same time is already reported there, so don't fail twice for it.
  if (user === "Nova" && (await page.getByRole("list", { name: "Decks" }).count()) === 0) {
    await expect(page.getByRole("heading", { name: "Build your first deck" })).toBeVisible();
  }
  if (user === "Dana") {
    // Dana's three decks, with their numbers filled in.
    const atraxa = tiles(page).filter({ hasText: "Atraxa Superfriends" });
    await expect(atraxa).toBeVisible();
    await expect(atraxa.getByText(/^(Legal|\d+ problems?)$/)).toBeVisible();
    await expect(atraxa.getByText(/^Own \d+ of \d+$/)).toBeVisible();
    await expect(tiles(page).filter({ hasText: "Mono-Red Burn" }).getByText(/^\$/)).toBeVisible();
  }
  await expectAllLoaded(page, problems);
  await shot(page, `${user}-${size}-decks`, true);

  await page.getByRole("link", { name: "Deleted decks" }).click();
  await page.waitForURL(/\/decks\/deleted/);
  await expect(page.getByRole("heading", { name: "Deleted decks" })).toBeVisible();
  await expectAllLoaded(page, problems);
  await shot(page, `${user}-${size}-deleted-decks`);

  await page.goto("/collections/deleted");
  await expect(page.getByRole("heading", { name: "Deleted collections" })).toBeVisible();
  await expectAllLoaded(page, problems);
  await shot(page, `${user}-${size}-deleted-collections`);
}

/**
 * New deck both ways (plain and "Import a deck list"), the tiles they make,
 * then recover and delete for good from the deleted decks page.
 */
async function createRound(page: Page, label: string, problems: string[]) {
  const stamp = `${Date.now()}`.slice(-6);
  const plain = `E2E ${label} ${stamp}`;
  const imported = `E2E ${label} import ${stamp}`;
  const made: string[] = [];

  try {
    await page.goto("/decks");
    await page.getByRole("link", { name: "New deck" }).first().click();
    await page.waitForURL(/\/deck\/create/);
    await expect(page.getByRole("heading", { name: "New deck" })).toBeVisible();

    // An empty name isn't sent.
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Deck name can't be empty" })).toBeVisible();
    await expectAllLoaded(page, problems);
    await shot(page, `${label}-create`);

    await page.getByLabel("Deck name").fill(plain);
    await page.getByLabel("Format").selectOption({ label: "Modern" });
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.waitForURL(/\/deck\/(?!create)[^/?]+$/);
    made.push(deckIdFrom(page));

    // Import a deck list makes "Create and import" the main button.
    await page.goto("/decks");
    await page.getByRole("link", { name: "Import a deck list" }).first().click();
    await page.waitForURL(/\/deck\/create\?import=1/);
    await page.getByLabel("Deck name").fill(imported);
    await page.getByLabel("Deck name").press("Enter");
    await page.waitForURL(/\/deck\/(?!create)[^/?]+\?import=1$/);
    made.push(deckIdFrom(page));

    // Errors on the deck page itself belong to its own spec.
    problems.splice(0);

    // Both show up as tiles on the list.
    await page.goto("/decks");
    const plainTile = tiles(page).filter({ hasText: plain });
    await expect(plainTile).toBeVisible();
    await expect(plainTile.getByText("Modern", { exact: true })).toBeVisible();
    await expect(plainTile.getByText("0 cards")).toBeVisible();
    await expect(plainTile.getByText("Empty. Time to add some cards.")).toBeVisible();
    await expect(tiles(page).filter({ hasText: imported }).getByText("Commander", { exact: true })).toBeVisible();
    await expectAllLoaded(page, problems);
    await shot(page, `${label}-decks-with-new`, true);

    // Deleting happens on the deck page (another spec), so do it directly.
    for (const id of made) expect(await mutate(page, "deck.softDelete", { deckId: id })).toBe(true);

    await page.goto("/decks/deleted");
    await expect(page.getByRole("listitem", { name: plain })).toBeVisible();
    await shot(page, `${label}-deleted-decks`);

    await page.getByRole("button", { name: `Recover ${plain}` }).click();
    await expect(page.getByRole("status").filter({ hasText: "is back in your decks" })).toBeVisible();
    await expect(page.getByRole("listitem", { name: plain })).toHaveCount(0);

    await page.getByRole("button", { name: `Delete ${imported} permanently` }).click();
    await page.getByRole("listitem", { name: imported }).getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page.getByRole("status").filter({ hasText: "for good" })).toBeVisible();
    await expect(page.getByRole("listitem", { name: imported })).toHaveCount(0);
    made.pop();
    await expectAllLoaded(page, problems);

    // The recovered deck is back on the list.
    await page.goto("/decks");
    await expect(tiles(page).filter({ hasText: plain })).toBeVisible();
  } finally {
    for (const id of made) await removeDeck(page, id);
  }
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const user of TEST_USERS) {
    test(`${user} can browse decks and deleted pages`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await browse(page, user, "desktop", problems);
    });

    test(`${user} can create, recover and delete decks`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await createRound(page, `${user}-desktop`, problems);
    });
  }
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  for (const user of TEST_USERS) {
    test(`${user} can browse decks and deleted pages`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await browse(page, user, "phone", problems);
    });

    test(`${user} can create, recover and delete decks`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await createRound(page, `${user}-phone`, problems);
    });
  }
});
