import { test, expect, type Locator, type Page } from "@playwright/test";

// Printing prices on the card page and the value chart on a collection
// page, in a real browser. Run by the "Link previews" CI job, which seeds
// the cards, prices and some made-up price history (e2e/prices/seed.mjs).
//
// E2E_SHOTS=<dir> saves screenshots there.

// Lightning Bolt, Secret Lair Countdown: non-foil and foil prices, the newest
// priced printing, so it's the one Casey's Trade binder gets.
const BOLT = "bba5ea18-4e58-42a8-b613-2178706476a6";
const BOLT_PLST = "132dc07f-74e2-4bd7-bdb1-4f5d5253c7f2";
const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;

/** Off Vercel, `next start`'s image optimizer and /_vercel/ scripts fail; not what this checks. */
function isOffVercelOnly(url: string) {
  try {
    const { pathname } = new URL(url);
    return pathname.startsWith("/_vercel/") || (!!process.env.CI && pathname.startsWith("/_next/image"));
  } catch {
    return false;
  }
}

/** Page errors, console errors, and failed or 4xx/5xx same-origin requests. */
function watchPage(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error" || isOffVercelOnly(msg.location().url)) return;
    problems.push(`console: ${msg.text()} (${msg.location().url})`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    if (failure.includes("ERR_ABORTED") || isOffVercelOnly(request.url())) return;
    problems.push(`failed: ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (isOffVercelOnly(response.url())) return;
    const url = new URL(response.url());
    if (url.origin === new URL(page.url() || "http://x").origin && response.status() >= 400) {
      problems.push(`${response.status()} ${url.pathname}`);
    }
  });
  return problems;
}

async function shot(page: Page, name: string, region?: ReturnType<Page["getByRole"]>) {
  if (!SHOTS) return;
  if (region) {
    await region.scrollIntoViewIfNeeded();
    await region.screenshot({ path: `${SHOTS}/prices-${name}-section.png` });
  }
  await page.screenshot({ path: `${SHOTS}/prices-${name}.png`, fullPage: true });
}

/**
 * A finish's price in the Market price boxes. The chart's table view (folded
 * away in a <details>) holds the same amounts, so it's left out.
 */
function priceBox(region: Locator, amount: string): Locator {
  return region.locator("span", { hasText: new RegExp(`^\\${amount.replace(".", "\\.")}$`) }).first();
}

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

test("card page shows this printing's price per finish and its history", async ({ page }) => {
  const problems = watchPage(page);
  await page.goto(`/card/${BOLT}`);

  const price = page.getByRole("region", { name: "Market price" });
  await expect(price).toBeVisible();
  await expect(priceBox(price, "$3.23")).toBeVisible();
  await expect(priceBox(price, "$18.20")).toBeVisible();
  await expect(price.getByText(/TCGplayer market price/)).toBeVisible();

  const chart = price.getByRole("img", { name: /Lightning Bolt price history/ });
  await expect(chart).toBeVisible();
  // Legend for both finishes, and a table view with every stored day plus today.
  await expect(price.getByText("Non-foil", { exact: true }).first()).toBeVisible();
  await price.getByText("Show as a table").click();
  await expect(price.getByRole("table").getByRole("row")).toHaveCount(12);

  // Hovering shows the day's prices.
  const box = await chart.boundingBox();
  await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5);
  await expect(price.getByRole("presentation")).toContainText("$");
  await shot(page, "card", price);
  await page.mouse.move(0, 0);

  const printings = page.getByRole("region", { name: "Printings and prices" });
  const rows = printings.getByRole("listitem");
  await expect(rows.first()).toContainText("This printing");
  await expect(rows).toHaveCount(5);
  const other = printings.getByRole("link", { name: /The List/ });
  await expect(other).toContainText("$0.61");
  await shot(page, "printings", printings);

  await other.click();
  await page.waitForURL(`**/card/${BOLT_PLST}`);
  await expect(priceBox(page.getByRole("region", { name: "Market price" }), "$0.61")).toBeVisible();
  // Only non-foil for this one, so no legend.
  await expect(page.getByRole("region", { name: "Printings and prices" }).getByRole("listitem").first()).toContainText(
    "The List",
  );
  expect(problems).toEqual([]);
});

test("Casey's collection shows its value over time, starting today", async ({ page }) => {
  test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
  const problems = watchPage(page);
  await signIn(page, "Casey");
  await page.getByRole("link", { name: /Trade binder/ }).first().click();
  // The Value stat is the first number in the collection's stats panel.
  const stats = page.getByRole("region", { name: "Collection stats" });
  const value = stats.getByRole("definition").first();
  await expect(value).toContainText("$");
  const total = (await value.textContent()) ?? "";
  const chart = page.getByRole("img", { name: /Collection value over time/ });
  await expect(chart).toBeVisible();
  // The chart's latest point is the page's own total.
  const amount = total.match(/\$[\d,.]+/)?.[0];
  expect(amount).toBeTruthy();
  expect(await chart.getAttribute("aria-label")).toContain(amount!);
  await shot(page, "collection", page.getByText("Value over time", { exact: true }).locator(".."));
  expect(problems).toEqual([]);
});

for (const name of TEST_USERS) {
  test(`card prices load for ${name}`, async ({ page }) => {
    test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
    const problems = watchPage(page);
    await signIn(page, name);
    await page.goto(`/card/${BOLT}`);
    await expect(priceBox(page.getByRole("region", { name: "Market price" }), "$3.23")).toBeVisible();
    await expect(page.getByRole("region", { name: "Printings and prices" })).toBeVisible();
    expect(problems).toEqual([]);
  });
}
