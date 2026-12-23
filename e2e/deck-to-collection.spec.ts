import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { watchPage } from "./pageWatch";

// "Add to collection" on the deck page (issue 157): builds a deck and a new
// collection through the tRPC API from cards that
// e2e/collections/seed-cards.mjs puts in the CI database, adds one card's
// missing copies with a tap on its count, adds the rest from the panel,
// checks the deck now shows them all owned, taps "+1" to add one more copy
// of a card already owned (issue 198), then cleans up.
//
// Set E2E_BASE_URL to run it against a preview. E2E_SHOTS=<dir> saves
// screenshots there.

const SHOTS = process.env.E2E_SHOTS;
// E2E_LOOK_SHOTS=1 prints screenshots to the log as E2E_IMAGE lines (the preview walk).
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
// The count pill opens a menu (issue 206): on in previews and in CI.
const COUNT_MENU = process.env.NEXT_PUBLIC_FEATURE_DECK_COUNT_MENU !== "off";

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

/** With the count menu on, a card's count opens it; otherwise its buttons are right there. */
async function openCopies(page: Page, card: string) {
  if (!COUNT_MENU) return;
  const pill = page.getByRole("button", { name: `Your ${card} copies` }).first();
  if ((await pill.getAttribute("aria-expanded")) !== "true") await pill.click();
  await expect(page.getByRole("dialog", { name: `Your ${card} copies` })).toBeVisible();
}

async function closeCopies(page: Page) {
  if (COUNT_MENU) await page.keyboard.press("Escape");
}
const USER = process.env.E2E_USER ?? "Vic";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.use({ viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

/**
 * Vercel previews send a bare OPTIONS fetch to "/" that gets 400 back (empty
 * body, not from our code); look-check.spec.ts skips it the same way. Any
 * other 4xx/5xx still fails the test.
 */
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

async function cardId(request: APIRequestContext, name: string): Promise<string> {
  const { items } = await query<{ items: { id: string; name: string }[] }>(request, "card.search", {
    name,
    limit: 20,
  });
  const card = items.find((item) => item.name === name);
  expect(card, `${name} is in the database`).toBeTruthy();
  return card!.id;
}

type Ownership = {
  totals: { needed: number; owned: number; missing: number };
  cards: { name: string; missing: number; owned: number }[];
};

test("a deck's missing cards go into a collection from the deck page", async ({ page }) => {
  const problems = watchPage(page);
  const realProblems = skipOptionsProbes(page, problems);
  await signIn(page, USER);
  const request = page.request;

  const stamp = Date.now().toString(36);
  const deck = await mutate<{ id: string }>(request, "deck.create", {
    name: `E2E To collection ${stamp}`,
    format: "modern",
  });
  const bolt = await cardId(request, "Lightning Bolt");
  const counterspell = await cardId(request, "Counterspell");
  const collectionName = `E2E Deck cards ${stamp}`;
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: collectionName,
    cards: [],
  });

  try {
    for (const [id, copies] of [
      [bolt, 4],
      [counterspell, 2],
    ] as const) {
      for (let i = 0; i < copies; i += 1) {
        await mutate(request, "deck.addCard", { deckId: deck.id, cardId: id, board: "main" });
      }
    }

    const start = await query<Ownership>(request, "deck.ownership", { deckId: deck.id });
    const missingOf = (name: string) => start.cards.find((card) => card.name === name)?.missing ?? 0;
    test.skip(
      missingOf("Lightning Bolt") === 0 || missingOf("Counterspell") === 0,
      `${USER} already owns enough Lightning Bolts or Counterspells`,
    );

    await page.goto(`/deck/${deck.id}`);

    // One tap on a card's need count adds just that card's missing copies.
    const bar = page.getByRole("group", { name: "Missing cards" });
    await expect(bar).toContainText(`Missing ${start.totals.missing} cards`);
    await bar.getByLabel("Collection for missing cards").selectOption({ label: collectionName });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/deck-to-collection-need.png` });
    // The count menu (issue 206): +1 adds just one, -1 takes it back out.
    if (COUNT_MENU && missingOf("Lightning Bolt") > 1) {
      await openCopies(page, "Lightning Bolt");
      await shot(page, "count-menu-open");
      await page.getByRole("button", { name: `Add just one Lightning Bolt to ${collectionName}` }).click();
      await expect(page.getByText(`Added 1 Lightning Bolt to ${collectionName}.`).first()).toBeVisible();
      const boltsMissing = async () =>
        (await query<Ownership>(request, "deck.ownership", { deckId: deck.id })).cards.find(
          (card) => card.name === "Lightning Bolt",
        )?.missing;
      await expect.poll(boltsMissing).toBe(missingOf("Lightning Bolt") - 1);
      const minus = page.getByRole("button", { name: `Take one Lightning Bolt out of ${collectionName}` });
      await expect(minus).toBeEnabled();
      await shot(page, "count-menu-after-plus-one");
      await minus.click();
      await expect(page.getByText(`Took 1 Lightning Bolt out of ${collectionName}.`).first()).toBeVisible();
      await expect.poll(boltsMissing).toBe(missingOf("Lightning Bolt"));
      await expect(minus).toBeDisabled();

      // Remove takes the card off the deck, not out of a collection, and the toast's Undo puts it back.
      await page.getByRole("button", { name: "Remove Lightning Bolt from the deck" }).click();
      const removed = page.getByRole("status").filter({ hasText: "Removed Lightning Bolt from the deck." });
      await expect(removed).toBeVisible();
      await shot(page, "count-menu-removed-undo");
      await expect.poll(boltsMissing).toBeUndefined();
      await removed.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByText("Put Lightning Bolt back in the deck.").first()).toBeVisible();
      await expect.poll(boltsMissing).toBe(missingOf("Lightning Bolt"));
      await closeCopies(page);

      // On a phone the same tap opens a bottom drawer.
      await page.setViewportSize({ width: 393, height: 852 });
      await openCopies(page, "Lightning Bolt");
      await expect(page.getByRole("dialog", { name: "Your Lightning Bolt copies" })).toHaveAttribute("aria-modal", "true");
      await shot(page, "count-menu-phone-drawer");
      await closeCopies(page);
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    const counterspells = missingOf("Counterspell");
    await openCopies(page, "Counterspell");
    await page.getByRole("button", { name: `Add ${counterspells} Counterspell to ${collectionName}` }).click();
    await expect(page.getByText(`Added ${counterspells} Counterspell to ${collectionName}.`).first()).toBeVisible();
    await closeCopies(page);
    // The count's add button is gone (a "+1" for another copy may take its place).
    await expect(page.getByRole("button", { name: new RegExp(`^Add \\d+ Counterspell to ${collectionName}$`) })).toHaveCount(0);
    const before = await query<Ownership>(request, "deck.ownership", { deckId: deck.id });
    expect(before.totals.missing).toBe(start.totals.missing - counterspells);
    await expect(bar).toContainText(`Missing ${before.totals.missing} card`);

    // The panel adds the rest in one go, starting on the collection picked above.
    await page.getByRole("button", { name: "Add to collection" }).click();
    const panel = page.getByRole("region", { name: "Add to a collection" });
    await expect(panel).toBeVisible();

    await expect(panel.getByLabel("Collection", { exact: true })).toHaveValue(collection.id);
    const missing = panel.getByRole("radio", { name: /Only what I'm missing/ });
    await expect(missing).toBeEnabled();
    await expect(missing).toBeChecked();
    await expect(panel.getByText(`Only what I'm missing (${before.totals.missing})`, { exact: true })).toBeVisible();

    const list = panel.getByRole("list", { name: "Cards to add" });
    await expect(list.getByRole("checkbox")).not.toHaveCount(0);
    if (SHOTS) await panel.screenshot({ path: `${SHOTS}/deck-to-collection-panel.png` });

    // "Every card" lists the whole deck.
    await panel.getByRole("radio", { name: /Every card in the deck \(6\)/ }).check();
    await expect(list).toContainText("4x");
    await missing.check();

    const add = panel.getByRole("button", { name: new RegExp(`^Add \\d+ cards? to ${collectionName}$`) });
    await add.click();
    await expect(page.getByText(new RegExp(`Added ${before.totals.missing} cards? to ${collectionName}`)).first()).toBeVisible();
    await expect(panel).toBeHidden();

    const after = await query<Ownership>(request, "deck.ownership", { deckId: deck.id });
    expect(after.totals.missing).toBe(0);
    // With owned copies on, the bar stays where it was so the list doesn't jump (PR 172).
    const addCopies = process.env.NEXT_PUBLIC_FEATURE_DECK_ADD_COPIES !== "off";
    if (addCopies) await expect(bar).toContainText("Nothing missing. Tap +1 on a card to add another copy to");
    else if (process.env.NEXT_PUBLIC_FEATURE_DECK_COPIES === "off") await expect(bar).toBeHidden();
    else await expect(bar).toContainText("Nothing missing now.");
    await expect(page.getByText(`Own ${after.totals.needed} of ${after.totals.needed}`, { exact: true })).toBeVisible();

    // "+1" adds one more copy of a card you already own enough of (issue 198).
    if (addCopies) {
      const ownedBolts = after.cards.find((card) => card.name === "Lightning Bolt")?.owned ?? 0;
      await openCopies(page, "Lightning Bolt");
      const plusOne = page.getByRole("button", { name: `Add another Lightning Bolt to ${collectionName}` });
      await expect(plusOne).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/deck-add-copy.png` });
      await plusOne.click();
      await expect(page.getByText(`Added 1 Lightning Bolt to ${collectionName}.`).first()).toBeVisible();
      await expect(plusOne).toBeEnabled();
      // Polled: an "Added 1 Lightning Bolt" toast can still be up from the count menu above.
      await expect
        .poll(async () => {
          const more = await query<Ownership>(request, "deck.ownership", { deckId: deck.id });
          return [more.cards.find((card) => card.name === "Lightning Bolt")?.owned, more.totals.missing];
        })
        .toEqual([ownedBolts + 1, 0]);
      await closeCopies(page);
    }

    // Opening it again, nothing is missing, so it starts on every card.
    await page.getByRole("button", { name: "Add to collection" }).click();
    await expect(panel.getByRole("radio", { name: /Only what I'm missing/ })).toBeDisabled();
    await expect(panel.getByText("You already own every card in this deck.", { exact: true })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/deck-to-collection-owned.png` });

    await page.waitForLoadState("networkidle");
    expect(realProblems()).toEqual([]);
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});
