import { test, expect, devices, type APIRequestContext, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// The single deck page, in a real browser, as each preview test user, on
// desktop and phone sizes. Needs the cards from e2e/collections/seed-cards.mjs
// (Lightning Bolt, Opt, Shock). Each test makes its own deck through the API
// and destroys it at the end, even when a step fails.
//
// E2E_SHOTS=<dir> saves screenshots there, and E2E_LOOK_SHOTS=1 prints them
// to the log as E2E_IMAGE lines.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  // Let the home page finish its own queries before moving on.
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot(SHOTS ? { path: `${SHOTS}/${name}.png` } : {});
  // Look check reads these out of the log for the PR.
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/png;base64,${image.toString("base64")}`);
}

async function expectAllLoaded(page: Page, problems: string[]) {
  await page.waitForLoadState("networkidle");
  expect(await brokenImagesInView(page)).toEqual([]);
  expect(problems).toEqual([]);
}

const toasts = (page: Page) => page.getByRole("region", { name: "Notifications" });

type TrpcResult<T> = { result: { data: { json: T } } };

/** Calls a tRPC mutation as the signed-in user (the API uses superjson). */
async function mutate<T>(request: APIRequestContext, path: string, input: unknown): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, { data: { json: input } });
  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as TrpcResult<T>;
  return body.result.data.json;
}

async function deckExists(request: APIRequestContext, id: string) {
  const input = encodeURIComponent(JSON.stringify({ json: { id } }));
  const response = await request.get(`/api/trpc/deck.getById?input=${input}`);
  return response.ok();
}

async function cardId(request: APIRequestContext, name: string): Promise<string> {
  const input = encodeURIComponent(JSON.stringify({ json: { name, limit: 20 } }));
  const response = await request.get(`/api/trpc/card.search?input=${input}`);
  expect(response.ok(), `card.search for ${name} answered ${response.status()}`).toBe(true);
  const { items } = ((await response.json()) as TrpcResult<{ items: { id: string; name: string }[] }>).result.data.json;
  const card = items.find((item) => item.name === name);
  expect(card, `${name} is in the database`).toBeTruthy();
  return card!.id;
}

async function addFromPanel(page: Page, name: string, board: string, touch = false) {
  const adder = page.getByRole("complementary", { name: "Add cards" });
  // On a phone, tap and type key by key like a person (Reid, Dec 19: the box
  // didn't clear after + on his phone).
  const press = async (target: ReturnType<Page["getByRole"]>) => (touch ? target.tap() : target.click());
  await press(adder.getByRole("group", { name: "Add to" }).getByRole("button", { name: board, exact: true }));
  const box = adder.getByLabel("Card name");
  if (touch) {
    await box.tap();
    await box.pressSequentially(name);
  } else {
    await box.fill(name);
  }
  // First the card name, then the printing.
  await press(adder.getByRole("button", { name: `Pick a printing of ${name}`, exact: true }));
  await press(adder.getByRole("button", { name: new RegExp(`^Add ${name} \\(.*\\) to ${board}$`) }).first());
}

/** Make a deck, fill it, edit it, then delete, recover and destroy it. */
async function fullRound(page: Page, label: string, problems: string[], touch = false) {
  const deck = await mutate<{ id: string }>(page.request, "deck.create", {
    name: `E2E ${label}`,
    format: "standard",
  });

  try {
    await page.goto(`/deck/${deck.id}`);
    await expect(page.getByRole("heading", { name: `E2E ${label}` })).toBeVisible();

    // A new deck says how to fill it.
    const empty = page.getByRole("region", { name: "Fill this deck" });
    await expect(empty.getByRole("button", { name: "Import a deck list" })).toBeVisible();
    await shot(page, `${label}-empty`);
    await empty.getByRole("button", { name: "Add cards" }).click();

    // Add from the pinned panel to the main deck and the sideboard.
    const adder = page.getByRole("complementary", { name: "Add cards" });
    await expect(adder).toBeVisible();
    await addFromPanel(page, "Lightning Bolt", "Main deck", touch);
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("1");
    // The box empties after an add, ready for the next card.
    await expect(adder.getByLabel("Card name")).toHaveValue("");
    await expect(adder.getByText(/Added Lightning Bolt \(.*\) to Main deck/)).toBeVisible();
    await addFromPanel(page, "Lightning Bolt", "Main deck", touch);
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("2");
    await addFromPanel(page, "Opt", "Sideboard", touch);
    await expect(page.getByLabel("Opt (Sideboard) count")).toHaveText("1");

    // A mis-tap comes back off with Undo.
    await addFromPanel(page, "Shock", "Main deck", touch);
    await expect(page.getByLabel("Shock (Main deck) count")).toHaveText("1");
    await adder.getByRole("button", { name: /^Undo adding Shock \(/ }).click();
    await expect(page.getByLabel("Shock (Main deck) count")).toHaveCount(0);
    await shot(page, `${label}-add-panel`);
    await adder.getByRole("button", { name: "Close add cards" }).click();
    await expect(adder).toHaveCount(0);

    // The header sums it up.
    const header = page.locator("header").filter({ hasText: "Your decks" });
    await expect(header.getByText("2 cards + 1 on the side")).toBeVisible();
    await expect(header.getByRole("button", { name: /problems?$/ })).toBeVisible();

    // Count edits show straight away and stick after a reload.
    await page.getByRole("button", { name: "Add one Lightning Bolt (Main deck)" }).click();
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("3");
    await page.getByRole("button", { name: "Remove one Lightning Bolt (Main deck)" }).click();
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("2");
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("2");

    // Move every copy to the sideboard.
    await page.getByLabel("Move Lightning Bolt (Main deck)").selectOption({ label: "Sideboard" });
    await expect(page.getByLabel("Lightning Bolt (Sideboard) count")).toHaveText("2");
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveCount(0);

    // Search, then each view. Whole cards (Cards view and the list's pop-out)
    // are on wherever the deckCardImages flag is: CI and previews.
    await page.getByLabel("Search this deck").fill("bolt");
    await expect(page.getByText("Showing 1 of 2")).toBeVisible();
    await page.getByLabel("Search this deck").fill("");
    const views = page.getByRole("group", { name: "View" });
    await expect(views.getByRole("button", { name: "Cards", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("img", { name: "Opt", exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Lightning Bolt", exact: true })).toBeVisible();
    await expectAllLoaded(page, problems);
    await shot(page, `${label}-cards`);
    await page.getByRole("button", { name: "List", exact: true }).click();
    await expect(page.getByRole("button", { name: "List", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Opt (Sideboard) count")).toHaveText("1");
    await shot(page, `${label}-list`);

    // The list shows the whole card: on hover, or on a phone a tap opens it.
    const opt = page.getByRole("link", { name: "Opt", exact: true });
    if (touch) {
      await opt.tap();
      const sheet = page.getByRole("dialog", { name: "Opt" });
      await expect(sheet.getByRole("img", { name: "Opt", exact: true })).toBeVisible();
      await expect(sheet.getByRole("link", { name: "Open card page" })).toBeVisible();
      await expect(page).toHaveURL(/\/deck\//);
      await expectAllLoaded(page, problems);
      await shot(page, `${label}-list-tap`);
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toHaveCount(0);
    } else {
      await opt.hover();
      const peek = page.getByRole("tooltip", { name: "Opt card" });
      await expect(peek.getByRole("img", { name: "Opt", exact: true })).toBeVisible();
      await expectAllLoaded(page, problems);
      await shot(page, `${label}-list-hover`);
      await page.mouse.move(0, 0);
      await expect(peek).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Art", exact: true }).click();
    await expect(page.getByText(/^Art: .*, © Wizards of the Coast$/).first()).toBeVisible();
    await shot(page, `${label}-art`);

    // Notes.
    await page.getByRole("button", { name: "Add notes" }).click();
    await page.getByLabel("Deck notes").fill("Burn them out.");
    // waitForLoadState("networkidle") is already met by now, so wait for the save itself.
    const saved = page.waitForResponse((r) => r.url().includes("deck.setDescription") && r.ok());
    await page.getByRole("button", { name: "Save notes" }).click();
    await saved;
    const notes = page.getByRole("region", { name: "Notes" });
    await expect(notes.getByText("Burn them out.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("region", { name: "Notes" }).getByText("Burn them out.")).toBeVisible();

    await expectAllLoaded(page, problems);

    // Delete from the menu, then recover from the banner.
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete deck" }).click();
    await page.waitForURL((url) => url.pathname === "/decks");
    await expect(toasts(page).getByText(/You can recover it from Deleted decks\./)).toBeVisible();

    await page.goto(`/deck/${deck.id}`);
    await expect(page.getByText("This deck is deleted. Recover it to make changes.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add cards", exact: true })).toHaveCount(0);
    await shot(page, `${label}-deleted`);
    await page.getByRole("button", { name: "Recover" }).click();
    await expect(toasts(page).getByText(/Recovered "E2E /)).toBeVisible();
    await expect(page.getByText("This deck is deleted. Recover it to make changes.")).toHaveCount(0);
    await expect(page.getByLabel("Lightning Bolt (Sideboard) count")).toHaveText("2");

    // Delete again, then for good.
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete deck" }).click();
    await page.waitForURL((url) => url.pathname === "/decks");
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await page.waitForURL((url) => url.pathname === "/decks");
    await expect(toasts(page).getByText(/Permanently deleted "E2E /)).toBeVisible();
    expect(await deckExists(page.request, deck.id)).toBe(false);

    await expectAllLoaded(page, problems);
  } finally {
    // Leaves nothing behind, even when a step above failed.
    if (await deckExists(page.request, deck.id)) {
      await mutate(page.request, "deck.softDelete", { deckId: deck.id });
      await mutate(page.request, "deck.destroy", { deckId: deck.id });
    }
  }
}

/**
 * Vercel previews answer the browser's OPTIONS probes of "/" with a 400,
 * which isn't the page's fault (look-check.spec.ts skips them the same way).
 */
function withoutOptionsProbes(page: Page, problems: string[]): () => string[] {
  const probed = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) probed.add(response.url());
  });
  return () =>
    problems.filter((problem) => ![...probed].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)));
}

/**
 * Commander has no sideboard: a Standard deck with a sideboard card turns
 * into a Commander deck, the leftover card shows outside the deck, and
 * nothing offers the sideboard any more.
 */
async function noSideboardRound(page: Page, label: string, problems: () => string[]) {
  const request = page.request;
  const expectLoaded = async () => {
    await page.waitForLoadState("networkidle");
    expect(await brokenImagesInView(page)).toEqual([]);
    expect(problems()).toEqual([]);
  };
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: `E2E ${label}`, format: "standard" });

  try {
    const bolt = await cardId(request, "Lightning Bolt");
    const opt = await cardId(request, "Opt");
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: bolt, board: "main" });
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: opt, board: "side" });
    await mutate(request, "deck.setFormat", { id: deck.id, format: "commander" });

    // The server refuses new sideboard cards in a Commander deck.
    const refused = await request.post("/api/trpc/deck.addCard", {
      data: { json: { deckId: deck.id, cardId: bolt, board: "side" } },
    });
    expect(refused.status()).toBe(400);
    const moveRefused = await request.post("/api/trpc/deck.moveCard", {
      data: { json: { deckId: deck.id, cardId: bolt, from: "main", to: "side" } },
    });
    expect(moveRefused.status()).toBe(400);

    await page.goto(`/deck/${deck.id}`);
    await expect(page.getByRole("heading", { name: `E2E ${label}` })).toBeVisible();

    // The leftover card sits outside the deck, can be taken off or moved, never added to.
    const outside = page.getByRole("region", { name: "Outside the deck" });
    await expect(outside.getByText("Commander decks don't have a sideboard.")).toBeVisible();
    await expect(page.getByLabel("Opt (Outside the deck) count")).toHaveText("1");
    await expect(page.getByRole("button", { name: "Add one Opt (Outside the deck)" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove one Opt (Outside the deck)" })).toBeVisible();
    const header = page.locator("header").filter({ hasText: "Your decks" });
    await expect(header.getByText("1 card + 1 outside the deck")).toBeVisible();

    // No move menu offers the sideboard.
    const boltMove = page.getByLabel("Move Lightning Bolt (Main deck)");
    await expect(boltMove.locator("option", { hasText: /Sideboard|Outside the deck/ })).toHaveCount(0);
    const optMove = page.getByLabel("Move Opt (Outside the deck)");
    await expect(optMove.locator("option", { hasText: "Main deck" })).toHaveCount(1);
    await expect(optMove.locator("option", { hasText: /Sideboard/ })).toHaveCount(0);
    await outside.scrollIntoViewIfNeeded();
    await expectLoaded();
    await shot(page, `${label}-outside-the-deck`);

    // Neither does the add panel.
    await page.getByRole("button", { name: "Add cards", exact: true }).click();
    const adder = page.getByRole("complementary", { name: "Add cards" });
    const boards = adder.getByRole("group", { name: "Add to" });
    await expect(boards.getByRole("button", { name: "Main deck", exact: true })).toBeVisible();
    await expect(boards.getByRole("button", { name: /Sideboard|Outside the deck/ })).toHaveCount(0);
    await shot(page, `${label}-add-panel`);
    await adder.getByRole("button", { name: "Close add cards" }).click();

    // Moving the leftover into the deck empties the outside section.
    await optMove.selectOption({ label: "Main deck" });
    await expect(page.getByLabel("Opt (Main deck) count")).toHaveText("1");
    await expect(page.getByRole("region", { name: "Outside the deck" })).toHaveCount(0);
    await expect(header.getByText("2 cards", { exact: true })).toBeVisible();
    await expectLoaded();
  } finally {
    if (await deckExists(page.request, deck.id)) {
      await mutate(page.request, "deck.softDelete", { deckId: deck.id });
      await mutate(page.request, "deck.destroy", { deckId: deck.id });
    }
  }
}

/**
 * The commander zone holds one commander, or two that pair up (issue 210).
 * Two partners go in, a third card is refused and stays where it was.
 */
async function commanderZoneRound(page: Page, label: string) {
  const request = page.request;
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: `E2E ${label}`, format: "commander" });

  try {
    for (const name of ["Thrasios, Triton Hero", "Tymna the Weaver", "Lightning Bolt"]) {
      await mutate(request, "deck.addCard", { deckId: deck.id, cardId: await cardId(request, name), board: "main" });
    }
    await page.goto(`/deck/${deck.id}`);
    const toCommander = (name: string) =>
      page.getByLabel(`Move ${name} (Main deck)`).selectOption({ label: "Commander" });

    for (const name of ["Thrasios, Triton Hero", "Tymna the Weaver"]) {
      await toCommander(name);
      await expect(page.getByLabel(`${name} (Commander) count`)).toHaveText("1");
      await page.waitForLoadState("networkidle");
    }

    await toCommander("Lightning Bolt");
    await expect(
      toasts(page).getByText("This deck already has two commanders, so Lightning Bolt can't be one too."),
    ).toBeVisible();
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("1");
    await expect(page.getByLabel("Lightning Bolt (Commander) count")).toHaveCount(0);
    await shot(page, `${label}-refused`);

    await page.reload();
    await expect(page.getByLabel("Lightning Bolt (Main deck) count")).toHaveText("1");
    await expect(page.getByLabel("Tymna the Weaver (Commander) count")).toHaveText("1");
  } finally {
    if (await deckExists(request, deck.id)) {
      await mutate(request, "deck.softDelete", { deckId: deck.id });
      await mutate(request, "deck.destroy", { deckId: deck.id });
    }
  }
}

test.describe("commander zone", () => {
  for (const [size, viewport] of [
    ["desktop", { width: 1440, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ] as const) {
    test(`takes a Partner pair and refuses a third card (${size})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await signIn(page, "Dana");
      await commanderZoneRound(page, `commander-zone-${size}`);
    });
  }

  test("Dana's seeded deck has two commanders and no complaint about them", async ({ page }) => {
    await signIn(page, "Dana");
    await page.goto("/decks");
    await page.getByRole("link", { name: /Thrasios and Tymna/ }).first().click();
    await page.waitForURL(/\/deck\/(?!create)/);
    await expect(page.getByLabel("Thrasios, Triton Hero (Commander) count")).toHaveText("1");
    await expect(page.getByLabel("Tymna the Weaver (Commander) count")).toHaveText("1");
    await expect(page.getByText(/can't be commanders together/)).toHaveCount(0);
  });
});

test.describe("no sideboard in Commander", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const user of TEST_USERS) {
    test(`${user} can't put cards on a Commander deck's sideboard`, async ({ page }) => {
      const problems = withoutOptionsProbes(page, watchPage(page));
      await signIn(page, user);
      await noSideboardRound(page, `${user}-no-sideboard`, problems);
    });
  }
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const user of TEST_USERS) {
    test(`${user} can build, edit, delete, recover and destroy a deck`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await fullRound(page, `${user}-desktop-deck`, problems);
    });
  }
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  for (const user of TEST_USERS) {
    test(`${user} can build, edit, delete, recover and destroy a deck`, async ({ page }) => {
      const problems = watchPage(page);
      await signIn(page, user);
      await fullRound(page, `${user}-phone-deck`, problems, true);
    });
  }
});
