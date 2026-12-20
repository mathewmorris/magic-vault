import { test, expect, devices, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";

// Foil and non-foil copies of one card side by side in a collection (issue
// 182, from Reid: two Elesh Norns, one foil, one not). Splits one copy of a
// card off as foil, adds a foil from the add panel, and adds the other finish
// back from a card, on desktop and phone sizes. Needs the splitFinishes flag
// (on in previews and in the Collections CI job). Leaves nothing behind.
//
// E2E_SHOTS=<dir> saves screenshots there.

const SHOTS = process.env.E2E_SHOTS;
// Look check sets this to print each picture into the log as well.
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const IMPORT_LABEL = "Import from Moxfield, Archidekt, ManaBox or Deckbox";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.skip(process.env.NEXT_PUBLIC_FEATURE_SPLIT_FINISHES === "off", "split finishes flag is off");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

/** Vercel previews' bare OPTIONS probe to "/" answers 400; skip it like the other specs. */
function skipOptionsProbes(page: Page, problems: string[]) {
  const urls = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) urls.add(response.url());
  });
  return () =>
    problems.filter((problem) => ![...urls].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)));
}

/** Deletes the collection on screen, so a failed run leaves nothing behind either. */
async function deleteCollection(page: Page) {
  if (!/\/collection\/(?!create)/.test(page.url())) return;
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete collection" }).click();
  await page.waitForURL((url) => url.pathname === "/collections");
}

/** Where a tile sits in the card grid, by its count label. */
async function tileIndex(page: Page, countLabel: string): Promise<number> {
  return page
    .getByRole("region", { name: "Cards" })
    .locator(":scope > ul:last-of-type > li")
    .evaluateAll(
      (items, label) => items.findIndex((item) => item.querySelector(`[aria-label="${label}"]`) !== null),
      countLabel,
    );
}

/** Deletes collections an earlier failed run of this spec left behind. */
async function clearLeftovers(page: Page) {
  for (let i = 0; i < 10; i++) {
    await page.goto("/collections");
    await page.waitForLoadState("networkidle");
    const leftover = page.locator("main a[href^='/collection/']").filter({ hasText: "E2E finishes" }).first();
    if ((await leftover.count()) === 0) return;
    await leftover.click();
    await page.waitForURL(/\/collection\/(?!create)/);
    await deleteCollection(page);
  }
}

async function round(page: Page, label: string, problems: () => string[]) {
  await clearLeftovers(page);
  await page.goto("/collections");
  await page.getByRole("link", { name: IMPORT_LABEL }).first().click();
  await page.waitForURL(/\/collection\/create/);
  await page.getByLabel("Collection name").fill(`E2E finishes ${label}`);
  await page.getByRole("button", { name: "Create and import" }).click();
  await page.waitForURL(/\/collection\/(?!create)/);
  try {
    await steps(page, label, problems);
  } finally {
    await deleteCollection(page);
  }
}

async function steps(page: Page, label: string, problems: () => string[]) {
  const panel = page.getByRole("region", { name: "Import cards" });
  await panel.getByLabel("Card list").fill("2 Lightning Bolt (A25) 141");
  await panel.getByRole("button", { name: "Preview" }).click();
  await panel.getByRole("button", { name: "Add 2 cards" }).click();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("2");

  // Two non-foil copies: one becomes foil, the other stays, side by side.
  await page.getByRole("button", { name: "Make one Lightning Bolt (Non-foil) foil" }).click();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("1");
  await expect(page.getByLabel("Lightning Bolt (Foil) count")).toHaveText("1");
  // Both finishes are in, so neither card offers to add the other.
  await expect(page.getByRole("button", { name: "Add a foil copy of Lightning Bolt" })).toHaveCount(0);
  const stats = page.getByRole("region", { name: "Collection stats" });
  await expect(stats.getByText("Cards", { exact: true }).locator("..")).toContainText("2");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("1");
  await expect(page.getByLabel("Lightning Bolt (Foil) count")).toHaveText("1");
  const nonfoil = await tileIndex(page, "Lightning Bolt (Non-foil) count");
  const foil = await tileIndex(page, "Lightning Bolt (Foil) count");
  expect(Math.abs(nonfoil - foil)).toBe(1);
  await page.getByLabel("Lightning Bolt (Foil) count").scrollIntoViewIfNeeded();
  await shot(page, `${label}-bolt-foil-and-nonfoil`);

  // Each keeps its own count.
  await page.getByRole("button", { name: "Add one Lightning Bolt (Foil)" }).click();
  await expect(page.getByLabel("Lightning Bolt (Foil) count")).toHaveText("2");
  await expect(page.getByLabel("Lightning Bolt (Non-foil) count")).toHaveText("1");

  // The add panel adds a printing as foil.
  await page.getByRole("button", { name: "Add cards", exact: true }).click();
  const adder = page.getByRole("complementary", { name: "Add cards" });
  await adder.getByLabel("Card name").fill("Opt");
  await adder.getByRole("button", { name: "Pick a printing of Opt", exact: true }).click();
  const addFoil = adder.getByRole("button", { name: /^Add Opt \(.*\) as foil$/ }).first();
  await expect(addFoil).toBeVisible();
  await shot(page, `${label}-add-panel-foil`);
  await addFoil.click();
  await expect(page.getByLabel("Opt (Foil) count")).toHaveText("1");
  await adder.getByRole("button", { name: "Close add cards" }).click();

  // A foil-only entry offers the non-foil, which lands next to it.
  await page.getByRole("button", { name: "Add a non-foil copy of Opt" }).click();
  await expect(page.getByLabel("Opt (Non-foil) count")).toHaveText("1");
  await expect(page.getByLabel("Opt (Foil) count")).toHaveText("1");

  await page.waitForLoadState("networkidle");
  expect(problems()).toEqual([]);
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Vic can keep foil and non-foil copies side by side", async ({ page }) => {
    const problems = skipOptionsProbes(page, watchPage(page));
    await signIn(page, "Vic");
    await round(page, "Vic-desktop", problems);
  });
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  test("Dana can keep foil and non-foil copies side by side", async ({ page }) => {
    const problems = skipOptionsProbes(page, watchPage(page));
    await signIn(page, "Dana");
    await round(page, "Dana-phone", problems);
  });
});
