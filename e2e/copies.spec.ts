import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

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
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(card!.name), format: "modern" });
  // In the deck before you own it: adding a card you own puts your copy straight in (step 3).
  await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id, card!.id],
  });

  try {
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
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(card!.name), format: "modern" });
  // In the deck before you own it: adding a card you own puts your copy straight in (step 3).
  await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
  await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id],
  });

  try {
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
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckName, format: "modern" });
  // In the deck before you own it: adding a card you own puts your copy straight in (step 3).
  await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id],
  });

  try {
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

test("+ uses your free copy, - gives it back, both with Undo, and Move here swaps decks", async ({ page }) => {
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const name = card!.name;
  const deckName = deckNameFor(name);
  const otherName = "Friday Night Deck";
  const collection = await mutate<{ id: string }>(request, "collection.create", {
    name: COLLECTION_NAME,
    cards: [card!.id, card!.id],
  });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckName, format: "modern" });
  const other = await mutate<{ id: string }>(request, "deck.create", { name: otherName, format: "modern" });
  const placed = async () => (await query<Summary>(request, "copies.summary")).placed;
  const toasts = page.getByRole("region", { name: "Notifications" });

  try {
    const before = await placed();
    // The other deck takes one of the two copies, this one the second.
    await mutate(request, "deck.addCard", { deckId: other.id, cardId: card!.id, board: "main" });
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    expect(await placed()).toBe(before + 2);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/deck/${deck.id}`);
    const count = page.getByLabel(`${name} (Main deck) count`).first();
    await expect(count).toHaveText("1");

    // None free for a second one: it says which deck has your copy.
    await page.getByRole("button", { name: `Add one ${name} (Main deck)` }).first().click();
    await expect(count).toHaveText("2");
    await expect(toasts).toContainText(`Added ${name}. Your copy is in ${otherName}.`);
    await page.waitForTimeout(400); // let the message fade in for the picture
    await shot(page, "smart-add-toast");

    // Move here, from the drawer. The slot fills on the tap.
    await page.getByRole("button", { name: `Manage ${name}` }).first().click();
    const drawer = page.getByRole("dialog", { name: `Manage: ${name}` });
    const strip = drawer.getByTestId("drawer-strip");
    await expect(strip.getByText("In deck")).toHaveCount(1);
    await shot(page, "smart-add-move-before");
    await drawer.getByRole("button", { name: /^Move .* here from Friday Night Deck$/ }).click();
    await expect(strip.getByText("In deck")).toHaveCount(2);
    await expect(drawer.getByTestId("drawer-moved")).toContainText(`here from ${otherName}`);
    await shot(page, "smart-add-moved");
    await drawer.getByTestId("drawer-moved").getByRole("button", { name: "Undo" }).click();
    await expect(drawer.getByTestId("drawer-moved")).toContainText("Put it back where it was");
    await expect(strip.getByText("In deck")).toHaveCount(1);
    await page.keyboard.press("Escape");

    // - gives a copy back when its slot goes, and Undo takes it in again.
    const less = page.getByRole("button", { name: `Remove one ${name} (Main deck)` }).first();
    await less.click();
    await expect(count).toHaveText("1");
    await less.click();
    await expect(toasts).toContainText("is back in your collection");
    expect(await placed()).toBe(before + 1);
    await toasts.getByRole("button", { name: "Undo" }).click();
    await expect(count).toHaveText("1");
    await expect.poll(placed).toBe(before + 2);

    // On a phone.
    await page.setViewportSize({ width: 412, height: 915 });
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: `Manage ${name}` }).first().click();
    const move = drawer.getByRole("button", { name: /^Move .* here from Friday Night Deck$/ });
    await expect(move).toBeVisible();
    // Big enough for a thumb, and inside the screen.
    const box = await move.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x + box!.width).toBeLessThanOrEqual(412);
    await shot(page, "smart-add-phone");
  } finally {
    for (const { id } of [deck, other]) await mutate(request, "deck.softDelete", { deckId: id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

test("the magic drawer fans out every version you own and swaps the one you pick", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_FEATURE_MAGIC_DRAWER === "off", "magic drawer flag is off");
  await signIn(page, USER);
  const request = page.request;

  const card = await pickCard(request);
  test.skip(!card, `${USER} already owns every card this test can use`);
  const name = card!.name;
  const collection = await mutate<{ id: string }>(request, "collection.create", { name: COLLECTION_NAME, cards: [card!.id] });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: deckNameFor(name), format: "modern" });

  try {
    await mutate(request, "collection.addCard", { collectionId: collection.id, cardId: card!.id, finish: "foil" });
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: card!.id, board: "main" });
    const drawer = page.getByRole("dialog", { name: `Manage: ${name}` });
    const animation = () => drawer.evaluate((el) => getComputedStyle(el).animationName);

    for (const [size, viewport] of [
      ["desktop", { width: 1280, height: 900 }],
      ["phone", { width: 412, height: 915 }],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.goto(`/deck/${deck.id}`);
      await page.getByRole("button", { name: `Manage ${name}` }).first().click();
      expect(await animation()).toBe(size === "phone" ? "drawer-up" : "drawer-side");

      const piles = drawer.getByTestId("drawer-piles").getByRole("button");
      await expect(piles).toHaveCount(2);
      await piles.nth(1).click();
      await expect(piles.nth(1)).toHaveAttribute("aria-pressed", "true");
      // Everything stays inside the drawer.
      const wide = await drawer.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(wide).toBeLessThanOrEqual(0);
      await page.waitForTimeout(700); // let the cards settle for the picture
      await shot(page, `magic-${size}`);

      // The deck's one slot is filled, so picking the foil swaps the plain one out.
      await drawer.getByRole("button", { name: /^Swap in for .*nonfoil$/ }).click();
      await expect(drawer.getByTestId("drawer-moved")).toContainText("is back in your collection");
      await expect(drawer.getByTestId("drawer-slots")).toContainText(" foil");
      await shot(page, `magic-${size}-swapped`);
      await drawer.getByTestId("drawer-moved").getByRole("button", { name: "Undo" }).click();
      await expect(drawer.getByTestId("drawer-slots")).toContainText("nonfoil");
    }

    // Less motion asked for: it just appears.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await page.getByRole("button", { name: `Manage ${name}` }).first().click();
    expect(await animation()).toBe("none");
    await expect(drawer.getByTestId("drawer-piles").getByRole("listitem").first()).toHaveCSS("animation-name", "none");
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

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
