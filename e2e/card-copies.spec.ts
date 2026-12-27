import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";

// The card page's Your copies panel, printing by printing (Reid, issue 181).
// Puts one printing of a card in a collection and another printing in a
// built deck, then checks each printing's page counts only its own copies
// and names the deck only under the printing that's in it. Cleans up after.
//
// Set E2E_BASE_URL to run it against a preview. E2E_SHOTS=<dir> saves
// screenshots there.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const USER = process.env.E2E_USER ?? "Dana";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.skip(process.env.NEXT_PUBLIC_FEATURE_CARD_COPIES_BY_PRINTING === "off", "copies by printing flag is off");

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, fullPage, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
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

type TrpcResult<T> = { result: { data: { json: T } } };

async function mutate<T>(request: APIRequestContext, path: string, input: unknown): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, {
    data: { json: input },
    headers: { "content-type": "application/json" },
  });
  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
  return ((await response.json()) as TrpcResult<T>).result.data.json;
}

async function query<T>(request: APIRequestContext, path: string, input: unknown): Promise<T> {
  const encoded = encodeURIComponent(JSON.stringify({ json: input }));
  const response = await request.get(`/api/trpc/${path}?input=${encoded}`);
  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
  return ((await response.json()) as TrpcResult<T>).result.data.json;
}

/** Plain old cards with several printings, in every preview database. */
const CANDIDATES = ["Serra Angel", "Shivan Dragon", "Craw Wurm", "Air Elemental", "Hill Giant", "Giant Growth"];

type Printing = { id: string; name: string; set_name: string | null; collector_number: string | null };

/** Two printings of the first candidate the test user owns no copy of. */
async function pickPrintings(request: APIRequestContext) {
  for (const name of CANDIDATES) {
    const { items } = await query<{ items: { id: string; name: string }[] }>(request, "card.search", { name, limit: 20 });
    const first = items.find((item) => item.name === name);
    if (!first) continue;
    const card = await query<Printing & { printings: Printing[] }>(request, "card.byId", { id: first.id });
    const other = card.printings.find((p) => p.set_name && p.collector_number);
    if (!other || !card.set_name) continue;
    const owned = await query<Record<string, { anyPrinting: number }>>(request, "card.owned", { cardIds: [card.id] });
    if ((owned[card.id]?.anyPrinting ?? 0) > 0) continue;
    return { name, a: card, b: other };
  }
  return null;
}

const label = (p: Printing) => `${p.set_name} #${p.collector_number}`;

test("each printing's page counts only its own copies and says where they are", async ({ page }) => {
  // Five or more page loads: room for a cold preview, and for the cleanup at the end.
  test.slow();
  const problems = watchPage(page);
  const realProblems = skipOptionsProbes(page, problems);
  await signIn(page, USER);
  const request = page.request;

  const picked = await pickPrintings(request);
  test.skip(!picked, `${USER} already owns every card this test can use`);
  const { a, b } = picked!;

  const stamp = Date.now().toString(36);
  const collectionName = `E2E Printings ${stamp}`;
  const deckName = `E2E Turtle ${stamp}`;
  const collection = await mutate<{ id: string }>(request, "collection.create", { name: collectionName, cards: [a.id] });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckName, format: "modern" });

  try {
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: b.id, board: "main" });
    await mutate(request, "deck.setBuilt", { id: deck.id, built: true });

    // The printing you own: one copy, in the collection. The deck holds the
    // other printing, so it shows only under that one.
    await page.goto(`/card/${a.id}`);
    const panel = page.getByRole("region", { name: "Your copies" });
    await expect(panel.getByTestId("this-printing-count")).toHaveText(/^You have 1 of this printing$/);
    const rows = panel.getByTestId("printing-copies");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(`This printing (${label(a)}) · Own 1`);
    await expect(rows.nth(0)).toContainText(collectionName);
    await expect(rows.nth(0)).not.toContainText(deckName);
    await expect(rows.nth(1)).toContainText(`${label(b)} · None owned · 1 in a deck`);
    await expect(rows.nth(1).getByRole("link", { name: `${deckName} (built)` })).toBeVisible();
    await panel.scrollIntoViewIfNeeded();
    await shot(page, "card-copies-owned-printing");

    // The deck's printing: none owned, one in the deck, one of another printing owned.
    await rows.nth(1).getByRole("link", { name: label(b) }).click();
    await page.waitForURL((url) => url.pathname === `/card/${b.id}`);
    const panelB = page.getByRole("region", { name: "Your copies" });
    await expect(panelB.getByTestId("this-printing-count")).toHaveText(
      "You have none of this printing · 1 in other printings",
    );
    await expect(panelB.getByTestId("printing-copies").nth(0)).toContainText(deckName);
    await panelB.scrollIntoViewIfNeeded();
    await shot(page, "card-copies-deck-printing");

    // A phone.
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto(`/card/${a.id}`);
    await expect(page.getByRole("region", { name: "Your copies" }).getByTestId("printing-copies")).toHaveCount(2);
    await page.getByRole("region", { name: "Your copies" }).scrollIntoViewIfNeeded();
    await shot(page, "card-copies-phone");

    // Room to read on Mat's iPhone (his note on PR 215): one side margin, not
    // two, each printing's facts on their own lines, and buttons a thumb can hit.
    await page.setViewportSize({ width: 390, height: 699 });
    const phonePanel = page.getByRole("region", { name: "Your copies" });
    expect(Math.round((await phonePanel.boundingBox())?.x ?? 0)).toBe(16);
    const firstRow = phonePanel.getByTestId("printing-copies").first();
    const nameBox = await firstRow.getByText("This printing", { exact: true }).boundingBox();
    const countBox = await firstRow.getByTestId("printing-count").boundingBox();
    expect(countBox?.y ?? 0).toBeGreaterThanOrEqual((nameBox?.y ?? 0) + (nameBox?.height ?? 0));
    expect(countBox?.height ?? 99, "the count stays on one line").toBeLessThan(30);
    for (const name of ["Add to collection", "Add to deck"]) {
      expect((await phonePanel.getByRole("button", { name }).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // The whole page, as tall as it is, on Mat's iPhone and on a desktop.
    if (SHOTS || PRINT_SHOTS) {
      for (const [name, size] of [["phone", { width: 390, height: 699 }], ["desktop", { width: 1440, height: 900 }]] as const) {
        await page.setViewportSize(size);
        await page.goto(`/card/${a.id}`);
        await expect(page.getByRole("region", { name: "Your copies" }).getByTestId("printing-copies")).toHaveCount(2);
        await page.waitForLoadState("networkidle");
        await shot(page, `room-card-${name}`, true);
        await page.getByRole("region", { name: "Your copies" }).evaluate((el) => el.scrollIntoView({ block: "center" }));
        await shot(page, `room-card-${name}-copies`);
      }
    }

    expect(realProblems()).toEqual([]);
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});
