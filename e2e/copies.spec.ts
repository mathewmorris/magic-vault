import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

// Real copies, step 1 (issue 206), on a preview as a test user. No screens
// yet, so this drives the copies calls: a fresh collection with 2 copies of a
// card and a built deck that wants 1. Sync makes the copies, the proposal puts
// one in the deck (nothing moves), and lowering the count retires a copy
// while keeping its history. Cleans up after.
//
// Set E2E_BASE_URL to run it against a preview.

const USER = process.env.E2E_USER ?? "Casey";
const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.skip(process.env.NEXT_PUBLIC_FEATURE_COPY_TRACKING === "off", "copy tracking flag is off");
// Both tests sync the same test user's copies, so they take turns.
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

type TrpcResult<T> = { result: { data: { json: T } } };

async function mutate<T>(request: APIRequestContext, path: string, input?: unknown): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, {
    data: { json: input ?? null },
    headers: { "content-type": "application/json" },
  });
  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
  return ((await response.json()) as TrpcResult<T>).result.data.json;
}

async function query<T>(request: APIRequestContext, path: string, input?: unknown): Promise<T> {
  const encoded = encodeURIComponent(JSON.stringify({ json: input ?? null }));
  const response = await request.get(`/api/trpc/${path}?input=${encoded}`);
  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
  return ((await response.json()) as TrpcResult<T>).result.data.json;
}

/** Plain old cards in every preview database. */
const CANDIDATES = ["Craw Wurm", "Hill Giant", "Air Elemental", "Serra Angel", "Shivan Dragon", "Giant Growth"];

/**
 * Names that read like a real player's, so the screenshots are easy to follow.
 * Each test picks a card nobody else's copy can claim, so a name tied to the
 * card doesn't clash with a deck a failed run left behind.
 */
const DECK_NAMES: Record<string, string> = {
  "Craw Wurm": "Wurm Stompy",
  "Hill Giant": "Giant Beatdown",
  "Air Elemental": "Sky Elementals",
  "Serra Angel": "Angel Flyers",
  "Shivan Dragon": "Dragon Fire",
  "Giant Growth": "Pump Spells",
};
const COLLECTION_NAME = "Trade Binder";

function deckNameFor(cardName: string): string {
  return DECK_NAMES[cardName] ?? `${cardName} Deck`;
}

/** A card the test user owns no copy of, so no other deck can claim ours. */
async function pickCard(request: APIRequestContext) {
  for (const name of CANDIDATES) {
    const { items } = await query<{ items: { id: string; name: string }[] }>(request, "card.search", { name, limit: 20 });
    const matches = items.filter((item) => item.name === name);
    if (matches.length === 0) continue;
    const owned = await query<Record<string, { anyPrinting: number }>>(request, "card.owned", { cardIds: [matches[0]!.id] });
    if ((owned[matches[0]!.id]?.anyPrinting ?? 0) > 0) continue;
    // An English printing with a real picture, so the screenshots show the card.
    for (const match of matches) {
      const detail = await query<{ lang: string | null; image_status: string }>(request, "card.byId", { id: match.id });
      if (detail.lang === "en" && detail.image_status !== "placeholder") return match;
    }
    return matches[0]!;
  }
  return null;
}

type Summary = { copies: number; placed: number; free: number; counts: number; inStep: boolean };
type Proposal = {
  placements: { copyId: string; deckId: string; board: string; cardId: string; copyCardId: string; otherVersion: boolean }[];
  decks: { deckId: string; filled: number; missing: number }[];
};

test("copies follow the collection counts, and a built deck gets a proposed copy", async ({ page }) => {
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id, card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(card!.name), format: "modern" });

  try {
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    await mutate(request, "deck.setBuilt", { id: deck.id, built: true });

    await mutate(request, "copies.sync");
    const summary = await query<Summary>(request, "copies.summary");
    expect(summary.inStep).toBe(true);
    expect(summary.copies).toBe(summary.counts);

    // The built deck gets one of our copies; nothing has moved.
    const proposal = await query<Proposal>(request, "copies.proposal");
    const ours = proposal.placements.filter((placement) => placement.deckId === deck.id);
    expect(ours).toEqual([expect.objectContaining({ cardId: card!.id, copyCardId: card!.id, otherVersion: false })]);
    expect(proposal.decks.find((d) => d.deckId === deck.id)).toMatchObject({ filled: 1, missing: 0 });
    expect((await query<Summary>(request, "copies.summary")).placed).toBe(summary.placed);

    // One copy leaves the collection: it's retired, its history kept.
    await mutate(request, "collection.removeCard", { collectionId: collection.id, cardId: card!.id });
    const result = await mutate<{ created: number; retired: number }>(request, "copies.sync");
    expect(result).toMatchObject({ created: 0, retired: 1 });
    expect((await query<Summary>(request, "copies.summary")).inStep).toBe(true);
    const history = await query<{ events: { kind: string }[] }>(
      request,
      "copies.history",
      { copyId: ours[0]!.copyId },
    );
    // Either copy may be the one that left; both keep their history.
    expect(history.events[0]?.kind).toBe("added");
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

test("the owned pill opens a Manage drawer that shows each copy the deck asks for", async ({ page }) => {
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(card!.name), format: "modern" });

  try {
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    const drawer = page.getByRole("dialog", { name: `Manage: ${card!.name}` });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("drawer-slots").getByRole("listitem")).toHaveCount(2);
    // What the server says for this card, which the drawer shows. The copy we
    // own fills one slot (here, or in a Built deck that lists the card first).
    const server = await query<{ counts: Record<string, number> }>(request, "copies.card", {
      deckId: deck.id,
      cardId: card!.id,
      board: "main",
    });
    console.log(`drawer counts for ${card!.name}: ${JSON.stringify(server.counts)}`);
    expect(server.counts.here).toBe(0);
    expect(server.counts.proposed + server.counts.elsewhere).toBe(1);
    expect(server.counts.missing).toBe(1);
    const summary = drawer.getByText(/^2 in deck · /);
    await expect(summary).toContainText("1 missing");
    await expect(summary).toContainText(server.counts.proposed ? "1 would go here" : "1 in another deck");
    await expect(drawer.getByTestId("drawer-history")).toContainText("Added to your collection");
    await shot(page, "drawer-desktop");

    // Escape closes it.
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // A phone: a bottom sheet.
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(/^2 in deck · /)).toContainText("1 missing");
    const box = await drawer.boundingBox();
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBeGreaterThanOrEqual(914);
    await shot(page, "drawer-phone");

    // The handle works like a phone bottom sheet: tap for full height, drag down
    // to shrink it to a small bar (it never closes that way), and the page
    // behind doesn't scroll while it's open. Only the X closes it.
    const handle = drawer.getByTestId("drawer-handle");
    await handle.click();
    await expect(drawer).toHaveAttribute("data-snap", "full");
    await settled(drawer);
    await shot(page, "drawer-phone-full");
    await handle.click();
    await expect(drawer).toHaveAttribute("data-snap", "half");
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await settled(drawer);
    const grip = await handle.boundingBox();
    expect(grip, "the handle is on screen").toBeTruthy();
    const x = grip!.x + grip!.width / 2;
    const y = grip!.y + grip!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, Math.min(y + 250, 900), { steps: 12 });
    await page.mouse.up();
    await expect(drawer).toHaveAttribute("data-snap", "min");
    await expect(drawer).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    await settled(drawer);
    await shot(page, "drawer-phone-min");

    // A tap on the small bar's handle brings it back; a tap outside shrinks it again.
    await handle.click();
    await expect(drawer).toHaveAttribute("data-snap", "half");
    await page.mouse.click(200, 100);
    await expect(drawer).toHaveAttribute("data-snap", "min");

    // From full height, a short drag down brings it back to half.
    await handle.click();
    await handle.click();
    await expect(drawer).toHaveAttribute("data-snap", "full");
    await settled(drawer);
    const top = await handle.boundingBox();
    const topY = top!.y + top!.height / 2;
    await page.mouse.move(x, topY);
    await page.mouse.down();
    await page.mouse.move(x, topY + 150, { steps: 10 });
    await page.mouse.up();
    await expect(drawer).toHaveAttribute("data-snap", "half");

    // The X closes it.
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toBeHidden();

    // Adding the missing copy from the drawer shows it there at once, as ready to put in.
    const bar = page.getByRole("group", { name: "Missing cards" });
    const picker = bar.getByLabel("Collection for missing cards");
    if ((await picker.count()) > 0) {
      await picker.selectOption(collection.id);
      await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
      await expect(drawer.getByTestId("drawer-slots")).toContainText("Missing");
      const add = drawer.getByRole("button", { name: `Add 1 ${card!.name} to ${COLLECTION_NAME}` });
      // The drawer updates in place (Mat on PR 215): the copy lines stay the
      // same element the whole time, and "Loading" never comes back, even when
      // the server's answer lands after the add.
      await page.evaluate(() => {
        const watch = window as unknown as { slotsLost: boolean; loadingSeen: boolean };
        const slots = document.querySelector('[data-testid="drawer-slots"]');
        watch.slotsLost = false;
        watch.loadingSeen = false;
        new MutationObserver(() => {
          if (!slots?.isConnected) watch.slotsLost = true;
          if (document.querySelector('[data-testid="card-drawer"]')?.textContent?.includes("Loading your copies")) watch.loadingSeen = true;
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
      });
      const sizeBefore = await drawer.getAttribute("data-snap");
      const reread = page.waitForResponse(
        (response) => response.url().includes("copies.card") && response.request().method() === "GET",
      );
      await add.click();
      await expect(drawer.getByTestId("drawer-slots")).not.toContainText("Missing", { timeout: 1000 });
      await expect(drawer.getByTestId("drawer-strip").getByText("Ready to put in").first()).toBeAttached();
      await expect(drawer.getByTestId("drawer-added")).toContainText(`Added 1 to ${COLLECTION_NAME}`);
      await reread;
      await page.waitForTimeout(500);
      const watched = await page.evaluate(() => {
        const watch = window as unknown as { slotsLost: boolean; loadingSeen: boolean };
        return { slotsLost: watch.slotsLost, loadingSeen: watch.loadingSeen };
      });
      expect(watched.slotsLost, "the copy lines were rebuilt").toBe(false);
      expect(watched.loadingSeen, "the drawer showed Loading again").toBe(false);
      expect(await drawer.getAttribute("data-snap")).toBe(sizeBefore);
      await expect(drawer.getByTestId("drawer-slots")).not.toContainText("Missing");
      await shot(page, "drawer-phone-added");
    }

    // Still nothing placed in a deck.
    expect((await query<Summary>(request, "copies.summary")).placed).toBe(0);
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

test("the review puts a free copy into a Built deck, and Undo takes it back out", async ({ page }) => {
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const deckName = deckNameFor(card!.name);
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckName, format: "modern" });

  try {
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    await mutate(request, "deck.setBuilt", { id: deck.id, built: true });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/decks");
    await page.getByRole("link", { name: "Put cards in decks" }).click();
    await page.waitForURL((url) => url.pathname === "/decks/placements");
    const ours = page.getByTestId("placement-deck").filter({ hasText: deckName });
    await expect(ours.getByTestId("placement-card")).toHaveCount(1);
    await expect(ours.getByRole("img", { name: card!.name })).toBeVisible();
    await expect(ours.getByTestId("placement-flow")).toContainText(COLLECTION_NAME);
    await expect(ours).toContainText("Built");
    await ours.scrollIntoViewIfNeeded();
    await shot(page, "placements-desktop");

    // Nothing moved yet.
    expect((await query<{ copies: number; placed: number }>(request, "copies.summary")).placed).toBe(0);

    const putIn = page.getByRole("button", { name: `Put 1 copy into ${deckName}` });
    await putIn.click();
    const applied = page.getByTestId("placements-applied");
    await expect(applied).toContainText(`1 card went into ${deckName}`);
    await expect(ours).toBeHidden();
    await shot(page, "placements-applied");

    // Undo puts it back up for review; then put it in again.
    await applied.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Took 1 card back out.").first()).toBeVisible();
    await expect(ours.getByTestId("placement-card")).toHaveCount(1);
    await putIn.click();
    await expect(applied).toContainText(`1 card went into ${deckName}`);

    // The deck's drawer now shows the copy in the deck.
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    const drawer = page.getByRole("dialog", { name: `Manage: ${card!.name}` });
    await expect(drawer.getByTestId("drawer-slots")).toContainText("In deck");
    await expect(drawer.getByTestId("drawer-history")).toContainText(`Went into ${deckName}`);
    await shot(page, "placements-drawer-after");
    await page.keyboard.press("Escape");

    // Undo through the server too, then the review on a phone lists the deck again.
    const undo = await mutate<{ freed: number }>(request, "copies.undoPlacements", {
      actionId: await lastPlacedAction(request, deck.id, card!.id),
    });
    expect(undo.freed).toBe(1);
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/decks/placements");
    await expect(ours.getByTestId("placement-card")).toHaveCount(1);
    await expect(ours.getByRole("img", { name: card!.name })).toBeVisible();
    await shot(page, "placements-phone");
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

/** Waits for the drawer's size change to finish, so the handle is where it ends up. */
test("taking a card from 4 down to 1 sends the other 3 copies back to the collection", async ({ page }) => {
  // Mat on PR 215: after taking a card from 4 down to 1, the drawer said the
  // 3 he took out were still in the deck he took them out of.
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const deckName = deckNameFor(card!.name);
  const label = `${card!.name} (Main deck)`;
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id, card!.id, card!.id, card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckName, format: "modern" });
  const fillDeck = async () => {
    await mutate(request, "deck.setCount", { deckId: deck.id, cardId: card!.id, board: "main", count: 4 });
    await mutate(request, "deck.setBuilt", { id: deck.id, built: true });
    await mutate(request, "copies.sync");
    await mutate(request, "copies.applyPlacements", { deckIds: [deck.id] });
  };
  const removeOne = async () => {
    // Phones keep the -1 behind a card's Edit button (PR 216).
    const edit = page.getByRole("button", { name: `Edit ${label}` }).first();
    if ((await edit.count()) > 0 && (await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
    await page.getByRole("button", { name: `Remove one ${label}` }).first().click();
  };
  const drawer = page.getByRole("dialog", { name: `Manage: ${card!.name}` });
  // The strip has one small card per copy; the lines below it fold repeats into "4×".
  const inDeck = drawer.getByTestId("drawer-strip").getByText("In deck");
  // Each round of taking 3 out adds 3 "Came out of" lines to the history.
  const backInCollection = async (rounds: number) => {
    await expect(inDeck).toHaveCount(1, { timeout: 15_000 });
    await expect(drawer.getByTestId("drawer-other-copies").getByRole("listitem")).toHaveCount(3);
    await expect(drawer.getByTestId("drawer-other-copies")).toContainText(COLLECTION_NAME);
    await expect(drawer.getByTestId("drawer-other-copies")).not.toContainText(`In ${deckName}`);
    await expect(drawer.getByTestId("drawer-history").getByText(`Came out of ${deckName}`)).toHaveCount(3 * rounds);
  };

  try {
    await fillDeck();

    // Phone: the drawer stays open as its small bar while you tap -1 three
    // times, and catches up by itself, with no page reload.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/deck/${deck.id}`);
    await page.evaluate(() => ((window as unknown as { samePage: boolean }).samePage = true));
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    await expect(inDeck).toHaveCount(4);
    await page.mouse.click(200, 120);
    await expect(drawer).toHaveAttribute("data-snap", "min");
    for (let i = 3; i >= 1; i--) {
      await removeOne();
      await expect(page.getByLabel(`${label} count`).first()).toHaveText(String(i), { timeout: 15_000 });
    }
    await drawer.getByTestId("drawer-handle").click();
    await expect(drawer).toHaveAttribute("data-snap", "half");
    await backInCollection(1);
    expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
    await settled(drawer);
    await shot(page, "drawer-phone-taken-down");
    await drawer.getByRole("button", { name: "Close" }).click();

    // Computer: back to 4 placed, then -1 three times with the side panel
    // closed (a click outside closes it there), and open it again.
    await fillDeck();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    await expect(inDeck).toHaveCount(4);
    await page.keyboard.press("Escape");
    for (let i = 3; i >= 1; i--) {
      await removeOne();
      await expect(page.getByLabel(`${label} count`).first()).toHaveText(String(i), { timeout: 15_000 });
    }
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.getByRole("button", { name: `Manage ${card!.name}` }).first().click();
    await backInCollection(2);
    await shot(page, "drawer-desktop-taken-down");
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

test("a copy used by the sideboard isn't counted again for the main deck's pill", async ({ page }) => {
  // Mat, Dec 31: Force of Will in Blue Power, 11 main and 1 sideboard. The
  // pill said "own 11 of 11" and Add offered 5 instead of 6, while the
  // drawer showed one missing, because the pill counted every copy he owns
  // for each board. Here: own 2, the main deck takes both, so the sideboard
  // is short one, and its pill has to say so.
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id, card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(card!.name), format: "modern" });

  try {
    await mutate(request, "deck.setCount", { deckId: deck.id, cardId: card!.id, board: "main", count: 2 });
    await mutate(request, "deck.setCount", { deckId: deck.id, cardId: card!.id, board: "side", count: 1 });
    await mutate(request, "deck.setBuilt", { id: deck.id, built: true });

    for (const size of [
      { name: "desktop", width: 1280, height: 900 },
      { name: "phone", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(`/deck/${deck.id}`);
      const main = page.locator('section[aria-label="Main deck"]').getByRole("button", { name: `Manage ${card!.name}` }).first();
      const side = page.locator('section[aria-label="Sideboard"]').getByRole("button", { name: `Manage ${card!.name}` }).first();
      await expect(main).toHaveText("own 2 of 2");
      await expect(side).toHaveText("own 0 of 1");

      // The drawer agrees: one missing, and the Add offers 1.
      await side.click();
      const drawer = page.getByRole("dialog", { name: `Manage: ${card!.name}` });
      await expect(drawer.getByTestId("drawer-strip").getByText("Missing")).toHaveCount(1);
      await expect(drawer.getByTestId("drawer-slots")).toContainText("No free copy");
      // The 2 copies the main deck uses are named by board, not by this deck's own name.
      await expect(drawer.getByTestId("drawer-other-copies")).toContainText("this deck's main deck");
      await expect(drawer.getByTestId("drawer-other-copies")).not.toContainText(deckNameFor(card!.name));
      const add = drawer.getByRole("button", { name: `Add 1 ${card!.name} to ${COLLECTION_NAME}` });
      if ((await page.getByLabel("Collection for missing cards").count()) > 0) await expect(add).toBeVisible();
      await shot(page, `pill-sideboard-${size.name}`);
      await drawer.getByRole("button", { name: "Close" }).click();
    }
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

async function settled(drawer: Locator) {
  await drawer.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
}

/** The action id of the latest "placed" event for the card in the deck, from its drawer data. */
async function lastPlacedAction(request: APIRequestContext, deckId: string, cardId: string): Promise<string> {
  const card = await query<{ slots: { state: string; copy?: { copyId: string } }[] }>(request, "copies.card", {
    deckId,
    cardId,
    board: "main",
  });
  const copyId = card.slots.find((slot) => slot.state === "here")?.copy?.copyId;
  expect(copyId, "a copy sitting in the deck").toBeTruthy();
  const history = await query<{ events: { kind: string; actionId: string | null }[] }>(request, "copies.history", {
    copyId,
  });
  const placed = [...history.events].reverse().find((event) => event.kind === "placed");
  expect(placed?.actionId, "a placed event with an action id").toBeTruthy();
  return placed!.actionId!;
}
