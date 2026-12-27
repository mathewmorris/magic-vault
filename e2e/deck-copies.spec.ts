import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { MODE_COOKIE, THEMES, THEME_COOKIE } from "../src/utils/theme/themes";
import { watchPage } from "./pageWatch";

// Owned copies while building (Mat and Reid, Dec 6): builds a collection with
// two copies of an old card (Shivan Dragon unless the test user owns one),
// a built deck holding both, and a second deck wanting four. Marks one as a
// proxy, then checks the second deck says the proxy and the copies in the
// built deck, the asterisk names the built deck, and both
// add-cards panels show how many you own and where. Cleans up after.
//
// Set E2E_BASE_URL to run it against a preview. E2E_SHOTS=<dir> saves
// screenshots there.

const SHOTS = process.env.E2E_SHOTS;
// E2E_LOOK_SHOTS=1 prints screenshots to the log as E2E_IMAGE lines (the preview walk).
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const USER = process.env.E2E_USER ?? "Nova";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.skip(process.env.NEXT_PUBLIC_FEATURE_DECK_COPIES === "off", "deck copies flag is off");
test.use({ viewport: { width: 1440, height: 900 } });

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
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

async function cardId(request: APIRequestContext, name: string): Promise<string> {
  const { items } = await query<{ items: { id: string; name: string }[] }>(request, "card.search", { name, limit: 20 });
  const card = items.find((item) => item.name === name);
  expect(card, `${name} is in the database`).toBeTruthy();
  return card!.id;
}

/** Plain old cards, one name each, in every preview database. */
const CANDIDATES = ["Shivan Dragon", "Serra Angel", "Craw Wurm", "Air Elemental", "Hill Giant"];

type Ownership = { totals: { needed: number; owned: number; missing: number; proxies: number; inOtherDecks: number } };

test("a deck shows proxies and copies sitting in a built deck", async ({ page }) => {
  const problems = watchPage(page);
  const realProblems = skipOptionsProbes(page, problems);
  await signIn(page, USER);
  const request = page.request;

  // The first of these the test user doesn't own yet, since people try the
  // preview as the test users too and their cards stay.
  let cardName = "";
  let dragon = "";
  for (const candidate of CANDIDATES) {
    const id = await cardId(request, candidate);
    const already = await query<Record<string, { anyPrinting: number }>>(request, "card.owned", { cardIds: [id] });
    if ((already[id]?.anyPrinting ?? 0) === 0) {
      cardName = candidate;
      dragon = id;
      break;
    }
  }
  test.skip(!dragon, `${USER} already owns every card this test can use`);

  const stamp = Date.now().toString(36);
  const builtName = `E2E Built ${stamp}`;
  const collectionName = `E2E Copies ${stamp}`;
  const collection = await mutate<{ id: string }>(request, "collection.create", { name: collectionName, cards: [dragon, dragon] });
  const built = await mutate<{ id: string }>(request, "deck.create", { name: builtName, format: "modern" });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: `E2E Wants dragons ${stamp}`, format: "modern" });

  try {
    for (let i = 0; i < 2; i += 1) await mutate(request, "deck.addCard", { deckId: built.id, cardId: dragon, board: "main" });
    for (let i = 0; i < 4; i += 1) await mutate(request, "deck.addCard", { deckId: deck.id, cardId: dragon, board: "main" });

    // The Built box on the first deck's page.
    await page.goto(`/deck/${built.id}`);
    const builtBox = page.getByRole("checkbox", { name: "Built" });
    // The box follows the saved deck, so click and wait rather than check().
    await builtBox.click();
    await expect(builtBox).toBeChecked();
    await expect(builtBox).toBeEnabled();
    await page.waitForLoadState("networkidle");

    // One proxy on the second deck, from the row's menu in List view.
    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List", exact: true }).click();
    const label = `${cardName} (Main deck)`;
    await page.getByRole("button", { name: `Edit ${label}` }).click();
    await page.getByRole("button", { name: `One more proxy ${label}` }).click();
    await expect(page.getByLabel(`${label} proxy count`)).toHaveText("1");
    await shot(page, "deck-copies-proxy-menu");
    await page.keyboard.press("Escape");

    await expect
      .poll(async () => (await query<Ownership>(request, "deck.ownership", { deckId: deck.id })).totals.proxies)
      .toBe(1);
    const { totals } = await query<Ownership>(request, "deck.ownership", { deckId: deck.id });
    expect(totals).toMatchObject({ needed: 4, proxies: 1, missing: 1, owned: 3, inOtherDecks: 2 });

    await page.reload();
    await expect(page.getByText("but 1 is a proxy and 2 are in another deck")).toBeVisible();
    // The tag says how many, so one proxy doesn't read as all of them (Mat, PR 172).
    await expect(page.getByText("1 proxy", { exact: true }).first()).toBeVisible();
    await shot(page, "deck-copies-header");

    // The asterisk names the built deck and links to it.
    const mark = page.getByRole("button", { name: `${cardName} is in ${builtName}` }).first();
    await mark.click();
    const where = page.getByRole("dialog", { name: `Where your ${cardName} copies are` });
    await expect(where).toContainText("You own 2. 2 are in another deck.");
    await expect(where.getByRole("link", { name: new RegExp(builtName) })).toHaveAttribute("href", `/deck/${built.id}`);
    await shot(page, "deck-copies-asterisk");
    await page.keyboard.press("Escape");

    // On a phone, in Stacked view too (Mat couldn't find the asterisk there).
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 412, height: 915 });
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Stacked", exact: true }).click();
    const phoneMark = page.getByRole("button", { name: `${cardName} is in ${builtName}` }).first();
    await expect(phoneMark).toBeVisible();
    await expect(page.getByText("1 proxy", { exact: true }).first()).toBeVisible();
    await phoneMark.click();
    await expect(page.getByRole("dialog", { name: `Where your ${cardName} copies are` })).toBeVisible();
    await shot(page, "deck-copies-phone-stacked");
    await page.keyboard.press("Escape");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List", exact: true }).click();

    // A second proxy on a phone doesn't move the page: the header lines keep their height and
    // the row stays under your thumb (Mat, PR 172: the header text made things jump).
    const headerLines = [page.getByTestId("deck-stats"), page.getByTestId("deck-copies-line")];
    const lineHeights = () => Promise.all(headerLines.map(async (line) => (await line.boundingBox())?.height ?? 0));
    const editRow = page.getByRole("button", { name: `Edit ${label}` });
    // Middle of the screen (or as far as the page scrolls), like a thumb would
    // have it. Right at the bottom edge, opening the row's menu scrolls to show
    // the menu, and that isn't what this checks.
    await editRow.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const heightsBefore = await lineHeights();
    const rowTop = (await editRow.boundingBox())?.y ?? 0;
    await editRow.click();
    await page.getByRole("button", { name: `One more proxy ${label}` }).click();
    await expect(page.getByLabel(`${label} proxy count`)).toHaveText("2");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("deck-copies-line")).toContainText("2 are proxies");
    expect(await lineHeights()).toEqual(heightsBefore);
    await expect
      .poll(async () => Math.abs(((await editRow.boundingBox())?.y ?? 0) - rowTop), {
        message: "the row you tapped stays where it was on screen",
      })
      .toBeLessThan(2);
    await shot(page, "deck-copies-phone-header");

    // The add panel on a phone: its search box is 16px so Safari doesn't zoom in past the close
    // button, and the deck behind it doesn't scroll (Mat, PR 172).
    await page.getByRole("button", { name: "Add cards", exact: true }).first().click();
    const phonePanel = page.getByRole("complementary", { name: "Add cards" });
    const boxFontSize = await phonePanel
      .getByLabel("Card name")
      .evaluate((box) => parseFloat(getComputedStyle(box).fontSize));
    expect(boxFontSize).toBeGreaterThanOrEqual(16);
    await expect(phonePanel.getByRole("button", { name: "Close add cards" })).toBeInViewport();
    expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe("fixed");
    await shot(page, "deck-copies-phone-add");
    // A swipe down on the sheet closes it (Mat, PR 172).
    await phonePanel.getByRole("heading", { name: "Add cards" }).evaluate((heading) => {
      const touch = (y: number) => new Touch({ identifier: 1, target: heading, clientX: 200, clientY: y });
      const fire = (type: string, touches: Touch[]) =>
        heading.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: touches }));
      fire("touchstart", [touch(300)]);
      fire("touchmove", [touch(360)]);
      fire("touchmove", [touch(460)]);
      fire("touchend", []);
    });
    await expect(phonePanel).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).position)).not.toBe("fixed");
    if (desktop) await page.setViewportSize(desktop);

    // The deck's add-cards panel says how many you own and where.
    await page.getByRole("button", { name: "Add cards", exact: true }).first().click();
    const addPanel = page.getByRole("complementary", { name: "Add cards" });
    await addPanel.getByLabel("Card name").fill(cardName);
    // First the card name, then its printings, which carry the line.
    await addPanel.getByRole("button", { name: `Pick a printing of ${cardName}`, exact: true }).click();
    await expect(addPanel.getByText(`Own 2 · in ${builtName} (built)`).first()).toBeVisible();
    await shot(page, "deck-copies-add-panel");

    // And so does the collection's.
    await page.goto(`/collection/${collection.id}`);
    await page.getByRole("button", { name: "Add cards", exact: true }).first().click();
    const collectionPanel = page.getByRole("complementary", { name: "Add cards" });
    await collectionPanel.getByLabel("Card name").fill(cardName);
    // First the card name, then its printings, which carry the line.
    await collectionPanel.getByRole("button", { name: `Pick a printing of ${cardName}`, exact: true }).click();
    await expect(collectionPanel.getByText(new RegExp(`^Own 2 · in .*${builtName} \\(built\\)`)).first()).toBeVisible();
    await shot(page, "deck-copies-collection-panel");

    await page.waitForLoadState("networkidle");
    expect(realProblems()).toEqual([]);
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "deck.softDelete", { deckId: built.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

/** Cards with many printings, so the deck can list one and the collection hold another. */
const REPRINTED = ["Llanowar Elves", "Giant Growth", "Dark Ritual", "Counterspell", "Shock"];

type PrintingOwnership = { totals: Ownership["totals"]; cards: { cardIds: string[]; otherPrintings?: { cardId: string }[] }[] };

test("another printing you own counts, and the deck can switch to it", async ({ page }) => {
  const problems = watchPage(page);
  const realProblems = skipOptionsProbes(page, problems);
  await signIn(page, USER);
  const request = page.request;

  // A card the test user owns no printing of, with two printings to tell apart.
  let cardName = "";
  let inDeck = "";
  let yours = "";
  for (const candidate of REPRINTED) {
    const { items } = await query<{ items: { id: string }[] }>(request, "card.printings", { name: candidate });
    if (items.length < 2) continue;
    const already = await query<Record<string, { anyPrinting: number }>>(request, "card.owned", { cardIds: [items[0]!.id] });
    if ((already[items[0]!.id]?.anyPrinting ?? 0) > 0) continue;
    cardName = candidate;
    inDeck = items[0]!.id;
    yours = items[1]!.id;
    break;
  }
  test.skip(!inDeck, `${USER} already owns every card this test can use`);

  const stamp = Date.now().toString(36);
  const collection = await mutate<{ id: string }>(request, "collection.create", { name: `E2E Printing ${stamp}`, cards: [yours] });
  const deck = await mutate<{ id: string }>(request, "deck.create", { name: `E2E Printing deck ${stamp}`, format: "modern" });

  try {
    await mutate(request, "deck.addCard", { deckId: deck.id, cardId: inDeck, board: "main" });

    // Your copy counts toward the deck (Mat's pick), with a note.
    const before = await query<PrintingOwnership>(request, "deck.ownership", { deckId: deck.id });
    expect(before.totals).toMatchObject({ needed: 1, owned: 1, missing: 0 });
    expect(before.cards[0]?.otherPrintings?.[0]?.cardId).toBe(yours);

    await page.goto(`/deck/${deck.id}`);
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List", exact: true }).click();
    const mark = page.getByRole("button", { name: `${cardName}: yours is another printing` }).first();
    await expect(mark).toBeVisible();
    await mark.click();
    const note = page.getByRole("dialog", { name: `Your printing of ${cardName}` });
    await expect(note).toContainText("not this printing");
    await shot(page, "deck-copies-other-printing");

    // One tap swaps the deck to the printing you own, and the note goes.
    await note.getByRole("button", { name: "Switch to yours" }).click();
    await expect
      .poll(async () => (await query<PrintingOwnership>(request, "deck.ownership", { deckId: deck.id })).cards[0]?.cardIds)
      .toStrictEqual([yours]);
    await expect(page.getByRole("button", { name: `${cardName}: yours is another printing` })).toHaveCount(0);
    const after = await query<PrintingOwnership>(request, "deck.ownership", { deckId: deck.id });
    expect(after.totals).toMatchObject({ needed: 1, owned: 1, missing: 0 });
    expect(after.cards[0]?.otherPrintings).toBeUndefined();

    await page.waitForLoadState("networkidle");
    expect(realProblems()).toEqual([]);
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    await mutate(request, "collection.softDelete", { collectionId: collection.id });
  }
});

/** Dana's full Commander deck, in every preview database. The tests below only look. */
const FULL_DECK = "preview-user-deckbuilder--muldrotha-graveyard-value";
/** Mat's iPhone, with Safari's bars showing. */
const PHONE = { width: 390, height: 699 };
const DESKTOP = { width: 1440, height: 900 };

test("pictures: the deck header on a phone and on a desktop", async ({ page }) => {
  test.skip(!SHOTS && !PRINT_SHOTS, "only takes pictures");
  await signIn(page, "Dana");
  for (const [name, size] of [["phone", PHONE], ["desktop", DESKTOP]] as const) {
    await page.setViewportSize(size);
    await page.goto(`/deck/${FULL_DECK}`);
    await expect(page.getByTestId("deck-stats")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await shot(page, `room-deck-${name}`);
  }
});

/** Where each button in the wide header is in the phone's More sheet. Add cards stays in the header. */
const IN_SHEET: Record<string, string[]> = {
  "Add cards": [],
  "Import a deck list": ["Import a deck list"],
  Share: ["Share"],
  Shared: ["Share"],
  "Add to collection": ["Add to collection"],
  Export: ["Copy as text", "Copy for MTG Arena", "Download Moxfield CSV"],
  "More actions": ["Delete deck"],
};

/** Big enough for a thumb (Apple's 44pt). */
const TAP = 44;

test("on a phone, Add cards and More reach everything the wide header does", async ({ page }) => {
  test.slow();
  const problems = watchPage(page);
  const realProblems = skipOptionsProbes(page, problems);
  await signIn(page, "Dana");
  const input = encodeURIComponent(JSON.stringify({ json: { id: FULL_DECK } }));
  const found = await page.request.get(`/api/trpc/deck.getById?input=${input}`);
  test.skip(!found.ok(), "this database doesn't have Dana's full deck");

  // What the wide header offers today. A new button there has to go in the
  // sheet and in the list above, or phones lose it.
  await page.setViewportSize(DESKTOP);
  await page.goto(`/deck/${FULL_DECK}`);
  const wide = page.getByTestId("deck-actions").getByRole("button");
  await expect(wide.first()).toBeVisible();
  const names = await wide.evaluateAll((all) => all.map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""));
  expect(names.filter((name) => !(name in IN_SHEET))).toEqual([]);
  expect(names).toContain("Export");
  const wanted = names.flatMap((name) => IN_SHEET[name] ?? []);

  // One row of two in every look, also on the narrowest iPhones.
  const phoneRow = page.getByTestId("deck-actions-phone");
  const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  for (const { id: look } of [...THEMES].reverse()) {
    await page.context().addCookies([
      { name: THEME_COOKIE, value: look, url: base },
      { name: MODE_COOKIE, value: "light", url: base },
    ]);
    for (const width of [375, PHONE.width]) {
      await page.setViewportSize({ ...PHONE, width });
      await page.goto(`/deck/${FULL_DECK}`);
      await expect(phoneRow.getByRole("button")).toHaveCount(2);
      await expect(page.getByTestId("deck-actions")).toBeHidden();
      const [add, more] = await Promise.all(["Add cards", "More actions"].map((name) => phoneRow.getByRole("button", { name }).boundingBox()));
      expect(Math.abs((add?.y ?? 0) - (more?.y ?? 99)), `${look} at ${width}: one row`).toBeLessThan(2);
      expect(Math.min(add?.height ?? 0, more?.height ?? 0)).toBeGreaterThanOrEqual(TAP);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `${look} at ${width}: nothing off the side`).toBeLessThanOrEqual(0);
    }
  }

  // The sheet has all of it, each with room for a thumb.
  const moreButton = phoneRow.getByRole("button", { name: "More actions" });
  const sheet = page.getByRole("dialog", { name: "More actions" });
  await moreButton.click();
  await expect(sheet).toBeVisible();
  const rows = sheet.getByRole("listitem").getByRole("button");
  expect((await rows.allTextContents()).map((text) => text.replace(/On$/, ""))).toEqual(wanted);
  for (const box of await Promise.all((await rows.all()).map((row) => row.boundingBox()))) {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(TAP);
  }
  // It slides in, so this waits for it to land on the bottom edge, full width.
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return [Math.round((box?.y ?? 0) + (box?.height ?? 0)), Math.round(box?.width ?? 0)];
    })
    .toEqual([PHONE.height, PHONE.width]);
  await shot(page, "room-deck-phone-more");

  // Escape closes it and hands focus back; so does a tap on the page behind.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(moreButton).toBeFocused();
  await moreButton.click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(PHONE.width / 2, 20);
  await expect(sheet).toBeHidden();

  // Its rows open the same panels the wide buttons do, and the page scrolls again after.
  await moreButton.click();
  await sheet.getByRole("button", { name: "Import a deck list" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Import a deck list" })).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe("hidden");
  if (wanted.includes("Add to collection")) {
    await moreButton.click();
    await sheet.getByRole("button", { name: "Add to collection" }).click();
    await expect(page.getByRole("region", { name: "Add to a collection" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Import a deck list" })).toBeHidden();
  }
  if (wanted.includes("Share")) {
    await moreButton.click();
    await sheet.getByRole("button", { name: /^Share/ }).click();
    await expect(page.getByRole("region", { name: "Share this deck" })).toBeVisible();
  }

  await page.waitForLoadState("networkidle");
  expect(realProblems()).toEqual([]);
});
