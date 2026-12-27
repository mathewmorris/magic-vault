import { test, expect, type Page } from "@playwright/test";

// The deck page's Combos and synergy panel (issue 160) and the sideboard
// being gone from Commander decks' add and move choices. The panel asks
// Commander Spellbook, which gets a stand-in in CI (look-check.yml,
// e2e/look-check/stand-ins.mjs) and is the real site on a preview. The EDHREC
// picks are made up by the app itself on previews and in CI
// (src/server/edhrec/standIn.ts), so no test ever asks EDHREC.
// E2E_LOOK_SHOTS=1 prints screenshots to the log as E2E_IMAGE lines and
// E2E_SHOTS=<dir> saves them as files.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const DANA_DECK = "/deck/preview-user-deckbuilder--muldrotha-graveyard-value";

// Two well-known combos sit in this list (Thassa's Oracle with Demonic
// Consultation), and more are a card away (Tainted Pact, for one).
const LIST = [
  "Commander",
  "1 Yuriko, the Tiger's Shadow",
  "",
  "Deck",
  "1 Thassa's Oracle",
  "1 Demonic Consultation",
  "1 Sol Ring",
  "1 Command Tower",
].join("\n");

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string, region?: ReturnType<Page["locator"]>) {
  if (!SHOTS && !PRINT_SHOTS) return;
  await page.waitForLoadState("networkidle").catch(() => {});
  const target = region ?? page;
  const image = await target.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

/** The tab button in the panel's Show group, and the number in its label. */
async function tabCount(panel: ReturnType<Page["locator"]>, name: RegExp) {
  const tab = panel.getByRole("group", { name: "Show" }).getByRole("button", { name });
  await expect(tab).toHaveText(/\(\d+\)/, { timeout: 30_000 });
  const text = (await tab.textContent()) ?? "";
  return { tab, count: Number(/\((\d+)\)/.exec(text)?.[1] ?? "0") };
}

test.use({ viewport: { width: 1440, height: 900 } });

test("Dana's Muldrotha deck shows its combos, near misses and picks", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "Dana");
  await page.goto(DANA_DECK);
  await expect(page.getByRole("heading", { name: "Muldrotha Graveyard Value" })).toBeVisible();

  const panel = page.getByRole("region", { name: "Combos and synergy" });
  await panel.scrollIntoViewIfNeeded();
  const inDeck = await tabCount(panel, /^Combos in this deck/);
  await shot(page, "combos-in-deck", panel);
  console.log(`Muldrotha: ${inDeck.count} combos in the deck`);

  const oneAway = await tabCount(panel, /^One card away/);
  await oneAway.tab.click();
  await expect(oneAway.tab).toHaveAttribute("aria-pressed", "true");
  await shot(page, "combos-one-away", panel);
  console.log(`Muldrotha: ${oneAway.count} combos one card away`);
  if (oneAway.count > 0) await expect(panel.getByRole("button", { name: /^Add / }).first()).toBeVisible();

  const picks = await tabCount(panel, /^Works with Muldrotha/);
  await picks.tab.click();
  expect(picks.count, "EDHREC picks for Muldrotha").toBeGreaterThan(0);
  await expect(panel.getByRole("button", { name: /^Add / }).first()).toBeVisible();
  await expect(panel.getByRole("link", { name: "EDHREC" }).first()).toBeVisible();
  await expect(panel.getByText(/test picks made up for previews/)).toBeVisible();
  await shot(page, "combos-picks", panel);

  // A Commander deck has no sideboard to move to.
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Cards", exact: true }).click();
  const move = page.getByRole("combobox", { name: "Move Sol Ring" }).first();
  await expect(move).toBeVisible();
  const choices = await move.locator("option").allTextContents();
  expect(choices).toContain("Commander");
  expect(choices.join("|")).not.toMatch(/side/i);
});

test("adding the missing card from One card away completes the combo", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "Dana");
  const deck = await trpc<{ id: string }>(page, "deck.create", { name: "E2E combos", format: "commander" });
  try {
    await page.goto(`/deck/${deck.id}?import=1`);
    const importer = page.getByRole("region", { name: "Import a deck list" });
    await importer.getByLabel("Deck list").fill(LIST);
    await importer.getByRole("button", { name: "Preview" }).click();
    await importer.getByRole("button", { name: "Import 5 cards" }).click();
    await expect(page.getByRole("heading", { name: "Check the import" })).toBeHidden();

    const panel = page.getByRole("region", { name: "Combos and synergy" });
    await panel.scrollIntoViewIfNeeded();
    const before = await tabCount(panel, /^Combos in this deck/);
    expect(before.count, "Thassa's Oracle and Demonic Consultation").toBeGreaterThan(0);

    const oneAway = await tabCount(panel, /^One card away/);
    expect(oneAway.count).toBeGreaterThan(0);
    await oneAway.tab.click();
    const add = panel.getByRole("button", { name: /^Add / }).first();
    const name = ((await add.textContent()) ?? "").replace(/^Add /, "");
    await shot(page, "combos-new-deck-one-away", panel);
    await add.click();
    // With real copies on, it says which copy it used instead of the board.
    const added = `Added ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
    await expect(page.getByText(new RegExp(`^${added}( to the main deck)?\\.`))).toBeVisible();

    // The panel asks again with the new list, and the combo moves over.
    await expect
      .poll(async () => (await tabCount(panel, /^Combos in this deck/)).count, { timeout: 30_000 })
      .toBeGreaterThan(before.count);
    await panel.getByRole("group", { name: "Show" }).getByRole("button", { name: /^Combos in this deck/ }).click();
    await shot(page, "combos-new-deck-after-add", panel);
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }
});
