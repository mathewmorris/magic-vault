import { test, expect, devices, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// Importing a deck list into a deck and copying it back out, in a real
// browser, as each preview test user. Every card name below is one that
// e2e/collections/seed-cards.mjs puts in the database. Each test makes its
// own deck through the API and deletes it again at the end.
//
// E2E_SHOTS=<dir> saves screenshots there.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
const FAKE = "Not A Real Card Xyzzy";

// An MTG Arena export: commander, deck, sideboard, and one line that matches
// nothing. It goes into a Commander deck, which has no sideboard, so Shock is
// left out with the reason.
const ARENA_LIST = [
  "Commander",
  "1 Ragavan, Nimble Pilferer",
  "",
  "Deck",
  "1 Sol Ring",
  "1 Arcane Signet",
  "1 Command Tower",
  "1 Lightning Bolt",
  `1 ${FAKE}`,
  "",
  "Sideboard",
  "2 Shock",
].join("\n");

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Calls a tRPC procedure as the signed-in user (superjson wire format). */
async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

async function importRound(page: Page, label: string, problems: string[], phone = false) {
  const deck = await trpc<{ id: string }>(page, "deck.create", { name: `E2E import ${label}`, format: "commander" });

  try {
    await page.goto(`/deck/${deck.id}?import=1`);
    const panel = page.getByRole("region", { name: "Import a deck list" });
    await expect(panel.getByRole("heading", { name: "Paste a deck list" })).toBeVisible();

    await panel.getByText("Where do I get the list?").click();
    await expect(panel.getByText("Moxfield:")).toBeVisible();

    await panel.getByLabel("Deck list").fill(ARENA_LIST);
    await expect(panel.getByRole("radio", { name: /Add to this deck/ })).toBeChecked();
    await panel.getByRole("button", { name: "Preview" }).click();

    await expect(panel.getByRole("heading", { name: "Check the import" })).toBeVisible();
    await expect(panel.getByText(`No card named "${FAKE}" was found`)).toBeVisible();
    await expect(panel.getByRole("heading", { name: /^Commander/ })).toBeVisible();
    await expect(panel.getByRole("heading", { name: /^Main deck/ })).toBeVisible();
    await expect(panel.getByRole("heading", { name: /^Sideboard/ })).toHaveCount(0);
    await expect(panel.getByText("Commander decks don't have a sideboard, so sideboard and maybeboard lines are left out")).toBeVisible();
    await shot(page, `${label}-deck-import-check`);

    // 1 commander + 4 main; the fake line and the sideboard stay out.
    await panel.getByRole("button", { name: "Import 5 cards" }).click();
    await expect(page.getByRole("heading", { name: "Check the import" })).toBeHidden();

    for (const name of ["Ragavan, Nimble Pilferer", "Sol Ring", "Arcane Signet", "Command Tower", "Lightning Bolt"]) {
      // The Cards view shows the card itself, named by its picture; the Art and List views name it in text.
      const card = page.getByRole("img", { name, exact: true }).or(page.getByText(name, { exact: true }));
      await expect(card.first()).toBeVisible();
    }
    await page.waitForLoadState("networkidle");
    expect(await brokenImagesInView(page)).toEqual([]);
    await shot(page, `${label}-deck-imported`);

    if (phone) {
      // On a phone the exports are in the More sheet.
      await page.getByRole("button", { name: "More actions" }).tap();
      await page.getByRole("dialog", { name: "More actions" }).getByRole("button", { name: "Copy as text" }).tap();
    } else {
      await page.getByRole("button", { name: "Export", exact: true }).click();
      await page.getByRole("menuitem", { name: "Copy as text" }).click();
    }
    await expect(page.getByRole("status").filter({ hasText: "Copied the deck list." })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("Commander\n1 Ragavan, Nimble Pilferer\n");
    expect(copied).toContain("1 Sol Ring");
    expect(copied).not.toContain("Shock");
    expect(copied).not.toContain(FAKE);

    expect(problems).toEqual([]);
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const user of TEST_USERS) {
    test(`${user} can import a deck list and copy it back out`, async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const problems = watchPage(page);
      await signIn(page, user);
      await importRound(page, `${user}-desktop`, problems);
    });
  }
});

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  test("Casey can import a deck list and copy it back out", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const problems = watchPage(page);
    await signIn(page, "Casey");
    await importRound(page, "Casey-phone", problems, true);
  });
});
