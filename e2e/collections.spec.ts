import { test, expect, devices, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { brokenImagesInView, watchPage } from "./pageWatch";

// The collections list and collection page, in a real browser, as each
// preview test user, on desktop and phone sizes. Run by the "Collections" CI
// job, which seeds the cards the test users' collections are built from
// (e2e/collections/seed-cards.mjs).
//
// E2E_SHOTS=<dir> saves screenshots there.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
const IMPORT_LABEL = "Import from Moxfield, Archidekt, ManaBox or Deckbox";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  // Let the home page finish its own queries before moving on, or the
  // aborted fetches log errors that aren't this page's.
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

/**
 * New collection by way of "Import from ...", then the whole round: import,
 * count and finish edits, search, sort, views, add from the side panel,
 * export, delete. Leaves nothing behind.
 */
async function fullRound(page: Page, label: string, problems: string[]) {
  await page.goto("/collections");
  await page.getByRole("link", { name: IMPORT_LABEL }).first().click();
  await page.waitForURL(/\/collection\/create/);
  await page.getByLabel("Collection name").fill(`E2E ${label}`);
  await page.getByRole("button", { name: "Create and import" }).click();
  await page.waitForURL(/\/collection\/(?!create)/);

  // The import panel is already open, with the per-site help.
  const panel = page.getByRole("region", { name: "Import cards" });
  await expect(panel.getByRole("heading", { name: IMPORT_LABEL })).toBeVisible();
  await panel.getByText("Where do I get the file?").click();
  await expect(panel.getByText("Open your Collection, then More, then Export CSV.")).toBeVisible();
  await panel.getByLabel("Card list").fill("2 Lightning Bolt\n1 Sol Ring\n1 Not A Real Card Xyzzy");
  await panel.getByRole("button", { name: "Preview" }).click();
  await expect(panel.getByRole("heading", { name: "Check the import" })).toBeVisible();
  await expect(panel.getByText('No card named "Not A Real Card Xyzzy" was found')).toBeVisible();
  await shot(page, `${label}-import-check`);
  await panel.getByRole("button", { name: "Add 3 cards" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 3 cards." })).toBeVisible();

  // Stats and art tiles.
  const stats = page.getByRole("region", { name: "Collection stats" });
  await expect(stats).toBeVisible();
  await expect(stats.getByText("Cards", { exact: true }).locator("..")).toContainText("3");
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("2");
  await shot(page, `${label}-collection`);

  // Count edits show straight away and stick after a reload.
  await page.getByRole("button", { name: "Add one Lightning Bolt (Non-foil)" }).click();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("3");
  await page.getByRole("button", { name: "Remove one Lightning Bolt (Non-foil)" }).click();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("2");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("2");

  // Finish change, where the printing has a foil.
  const finish = page.getByLabel("Finish for Sol Ring");
  if (await finish.count()) {
    const options = await finish.locator("option").allTextContents();
    if (options.includes("Foil")) {
      await finish.selectOption({ label: "Foil" });
      await expect(page.getByLabel("Sol Ring (Foil) count")).toHaveText("1");
    }
  }

  // Search and filters.
  const search = page.getByLabel("Search this collection");
  await search.fill("bolt");
  await expect(page.getByText("Showing 1 of 2")).toBeVisible();
  await search.fill("");
  await page.getByRole("button", { name: "Red", exact: true }).click();
  await expect(page.getByText("Showing 1 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Sort").selectOption({ label: "Price (high to low)" });
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cards", exact: true })).toHaveAttribute("aria-pressed", "true");
  await shot(page, `${label}-cards-view`);
  await page.getByRole("button", { name: "Art", exact: true }).click();

  // Add from the pinned panel without leaving the page.
  await page.getByRole("button", { name: "Add cards", exact: true }).click();
  const adder = page.getByRole("complementary", { name: "Add cards" });
  await adder.getByLabel("Card name").fill("Opt");
  // First the card name, then the printing.
  await adder.getByRole("button", { name: "Pick a printing of Opt", exact: true }).click();
  const addOpt = adder.getByRole("button", { name: /^Add Opt \(/ }).first();
  await addOpt.click();
  await expect(page.getByLabel("Opt (Non-foil) count")).toHaveText("1");
  await expect(adder.getByText("You have 1").first()).toBeVisible();
  // The box empties for the next name, while the printings stay up for another copy.
  await expect(adder.getByLabel("Card name")).toHaveValue("");
  await expect(addOpt).toBeVisible();
  await shot(page, `${label}-add-panel`);
  await adder.getByRole("button", { name: "Close add cards" }).click();

  // Export downloads a CSV with the cards in it.
  await page.getByRole("button", { name: "Export" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "CSV (Moxfield)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv).toContain("Lightning Bolt");
  expect(csv).toContain("Opt");

  await expectAllLoaded(page, problems);

  // Clean up.
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete collection" }).click();
  await page.waitForURL((url) => url.pathname === "/collections");
}

/** The collections list, then the user's first collection if they have one. */
async function browse(page: Page, user: string, size: string, problems: string[]) {
  await page.goto("/collections");
  await expect(page.getByRole("heading", { name: "Your collections" })).toBeVisible();
  const tiles = page.locator("main ul li a[href^='/collection/']:not([href$='create'])");
  // Nova starts empty. A failed import round earlier in the run can leave one
  // behind, and that failure is already reported, so don't fail twice for it.
  if (user === "Nova" && (await tiles.count()) === 0) {
    await expect(page.getByRole("heading", { name: "Start your first collection" })).toBeVisible();
    await expect(page.getByRole("link", { name: IMPORT_LABEL }).first()).toBeVisible();
  }
  await expectAllLoaded(page, problems);
  await shot(page, `${user}-${size}-collections`);

  if ((await tiles.count()) === 0) return;
  await tiles.first().click();
  await page.waitForURL(/\/collection\//);
  await expect(page.getByRole("region", { name: "Collection stats" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
  // The header with the main actions stays on screen while scrolling.
  await page.mouse.wheel(0, 1500);
  await expect(page.getByRole("button", { name: /^Import/ })).toBeInViewport();
  await page.mouse.wheel(0, -1500);
  await expectAllLoaded(page, problems);
  await shot(page, `${user}-${size}-collection`);
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const user of TEST_USERS) {
    test(`${user} can browse collections`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await browse(page, user, "desktop", problems);
    });

    test(`${user} can import, edit, add, export and delete`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await fullRound(page, `${user}-desktop`, problems);
    });
  }
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  for (const user of TEST_USERS) {
    test(`${user} can browse collections`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await browse(page, user, "phone", problems);
    });
  }

  test("Casey can import, edit, add, export and delete", async ({ page }) => {
    const problems = watchPage(page);
    await signIn(page, "Casey");
    await fullRound(page, "Casey-phone", problems);
  });
});
