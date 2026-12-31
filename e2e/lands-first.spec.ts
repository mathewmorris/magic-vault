import { test, expect, devices, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";
import { MODE_COOKIE, THEMES, THEME_COOKIE } from "../src/utils/theme/themes";

// The "Lands first" sort on the deck and collection pages (Mat, Dec 31), on
// desktop and phone sizes. Only looks at the test users' own cards: Dana's
// "Atraxa Superfriends" deck and Casey's "Bulk commons" (testUsers.ts).
//
// Run by look-check.yml. E2E_SHOTS=<dir> saves screenshots there, and
// E2E_LOOK_SHOTS=1 prints them to the log as E2E_IMAGE lines.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const LAND_NAMES = ["Command Tower", "Forest", "Island", "Mountain"];

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([
    { name: THEME_COOKIE, value: THEMES[0]!.id, url },
    { name: MODE_COOKIE, value: "dark", url },
  ]);
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((at) => at.pathname === "/");
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  await page.waitForLoadState("networkidle").catch(() => {});
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

/** Card names in page order, read from their count labels, e.g. "Forest (Main deck) count". */
async function cardNames(page: Page, region: string): Promise<string[]> {
  const labels = await page
    .getByRole("region", { name: region, exact: true })
    .locator('[aria-label$=") count"]')
    .evaluateAll((all) => all.map((el) => el.getAttribute("aria-label") ?? ""));
  return labels.map((label) => label.replace(/ \([^)]*\) count$/, ""));
}

/** Every land comes before every other card, and there are some of each. */
function expectLandsFirst(names: string[]) {
  const lands = names.map((name) => LAND_NAMES.includes(name));
  expect(lands).toContain(true);
  expect(lands).toContain(false);
  expect(lands.lastIndexOf(true), names.join(", ")).toBeLessThan(lands.indexOf(false));
}

/** Real problems only: a Vercel preview's bare OPTIONS probe to "/" answers 400, which isn't our code. */
function watch(page: Page) {
  const problems = watchPage(page);
  const probes = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) probes.add(response.url());
  });
  return () =>
    problems.filter((problem) => ![...probes].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)));
}

/** Puts the search and sort bar at the top of the screen, for the pictures. */
async function showList(page: Page, search: string) {
  await page.getByRole("searchbox", { name: search }).evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90);
  });
}

async function deckRound(page: Page, size: string) {
  const problems = watch(page);
  await signIn(page, "Dana");
  await page.goto("/decks");
  await page.locator("a[href^='/deck/']").filter({ hasText: "Atraxa Superfriends" }).first().click();
  await page.waitForURL(/\/deck\/(?!create)/);
  const board = page.getByRole("region", { name: "Main deck", exact: true });
  const views = page.getByRole("group", { name: "View" });
  const main = () => cardNames(page, "Main deck");
  const sort = page.getByRole("combobox", { name: "Sort" });
  const group = page.getByRole("button", { name: "Group by type" });
  await expect(board.getByRole("heading", { name: /^Lands/ })).toBeVisible();

  await showList(page, "Search this deck");
  await shot(page, `${size}-deck-by-name`);

  // Grouped by type (how the page starts), the Lands section moves to the top.
  await sort.selectOption({ label: "Lands first" });
  await expect(async () => expectLandsFirst(await main())).toPass();
  await showList(page, "Search this deck");
  await shot(page, `${size}-deck-lands-first`);

  // Not grouped, it's one list with the lands on top.
  await group.click();
  await expect(group).toHaveAttribute("aria-pressed", "false");
  expectLandsFirst(await main());

  // Stacked by mana value, the Lands stack leads.
  await views.getByRole("button", { name: "Stacked", exact: true }).click();
  await expect(board.locator("ul[aria-label]").first()).toHaveAttribute("aria-label", "Lands");

  // The pick sticks after a reload, and Name puts things back.
  await page.reload();
  await expect(sort).toHaveValue("lands");
  await sort.selectOption({ label: "Name" });
  await views.getByRole("button", { name: "Cards", exact: true }).click();
  await group.click();
  await expect(async () => expect(LAND_NAMES).toContain((await main()).at(-1))).toPass();
  expect(problems()).toEqual([]);
}

async function collectionRound(page: Page, size: string) {
  const problems = watch(page);
  await signIn(page, "Casey");
  await page.goto("/collections");
  await page.locator("a[href^='/collection/']").filter({ hasText: "Bulk commons" }).first().click();
  await page.waitForURL(/\/collection\/(?!create)/);
  const sort = page.getByRole("combobox", { name: "Sort" });

  await sort.selectOption({ label: "Name" });
  await expect(page.getByLabel("Forest (Non-foil) count")).toBeVisible();
  await showList(page, "Search this collection");
  await shot(page, `${size}-collection-by-name`);

  await sort.selectOption({ label: "Lands first" });
  await expect(async () => expectLandsFirst(await cardNames(page, "Cards"))).toPass();
  await showList(page, "Search this collection");
  await shot(page, `${size}-collection-lands-first`);
  expect(problems()).toEqual([]);
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("desktop: a deck shows its lands first", ({ page }) => deckRound(page, "desktop"));
  test("desktop: a collection shows its lands first", ({ page }) => collectionRound(page, "desktop"));
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);
  test("phone: a deck shows its lands first", ({ page }) => deckRound(page, "phone"));
  test("phone: a collection shows its lands first", ({ page }) => collectionRound(page, "phone"));
});
