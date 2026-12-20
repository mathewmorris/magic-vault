import { test, expect, type Page } from "@playwright/test";
import { LOOK_BACK, MAGIC_BACK_URL } from "../src/utils/theme/cardBacks";
import { MODE_COOKIE, THEMES, THEME_COOKIE, type ThemeId } from "../src/utils/theme/themes";

// A card back per look (Mat, Dec 20 2026): Open Late and Phosphor get Magic
// Vault sleeves, Lamplight gets the real Magic back. Checks Settings shows
// all three, the real back's picture is there, and a deck card whose picture
// can't load shows the back for the look that's on. Needs the cardBacks flag
// (CI and previews). Run in CI by decks.yml, against a local build.
// E2E_SHOTS=<dir> saves screenshots there.

const SHOTS = process.env.E2E_SHOTS;
// What each look's back is marked as: its own sleeve, or "magic" for the real back.
const EXPECTED = Object.fromEntries(
  THEMES.map(({ id }) => [id, LOOK_BACK[id] === "magic" ? "magic" : id]),
) as Record<ThemeId, string>;

async function useLook(page: Page, look: ThemeId, mode: "dark" | "light" = "dark") {
  const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([
    { name: THEME_COOKIE, value: look, url: base },
    { name: MODE_COOKIE, value: mode, url: base },
  ]);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

test("the real Magic back's picture is there", async ({ request }) => {
  const response = await request.get(MAGIC_BACK_URL);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^image\//);
});

for (const { id: look, name } of THEMES) {
  test(`Settings shows each look's card back, in ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await useLook(page, look);
    await page.goto("/settings");
    const section = page.getByRole("region", { name: "Card backs" });
    await expect(section).toBeVisible();
    for (const theme of THEMES) {
      const option = section.locator(`[data-card-back-option="${theme.id}"]`);
      await expect(option).toContainText(theme.name);
      await expect(option.locator(`[data-card-back="${EXPECTED[theme.id]}"]`)).toBeVisible();
    }
    const magicLook = THEMES.find((theme) => LOOK_BACK[theme.id] === "magic");
    if (magicLook) await expect(section.locator(`[data-card-back-option="${magicLook.id}"]`)).toContainText("Real Magic back");
    await section.scrollIntoViewIfNeeded();
    await page.waitForLoadState("networkidle");
    await shot(page, `card-backs-settings-${look}`);
  });
}

test("a deck card that's still loading shows the back for the look that's on", async ({ page }) => {
  test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
  await page.setViewportSize({ width: 1280, height: 900 });
  // Card pictures never arrive, so every card keeps its back.
  await page.route(/cards\.scryfall\.io/, (route) => route.abort());
  await page.goto("/preview-login");
  await page.getByRole("button", { name: /Dana/ }).click();
  await page.waitForURL((url) => url.pathname === "/");

  const deck = await trpc<{ id: string }>(page, "deck.create", { name: "E2E card backs", format: "commander" });
  try {
    await page.goto(`/deck/${deck.id}?import=1`);
    const panel = page.getByRole("region", { name: "Import a deck list" });
    await panel.getByLabel("Deck list").fill(["Commander", "1 Ragavan, Nimble Pilferer", "", "Deck", "1 Lightning Bolt"].join("\n"));
    await panel.getByRole("button", { name: "Preview" }).click();
    await panel.getByRole("button", { name: "Import 2 cards" }).click();
    await expect(page.getByRole("heading", { name: "Check the import" })).toBeHidden();

    for (const { id: look } of THEMES) {
      await useLook(page, look);
      await page.goto(`/deck/${deck.id}`);
      const back = page.locator(`[data-card-back="${EXPECTED[look]}"]:visible`).first();
      await expect(back).toBeVisible();
      // The other looks' backs are in the page but hidden.
      for (const other of THEMES.filter((theme) => theme.id !== look)) {
        await expect(page.locator(`[data-card-back="${EXPECTED[other.id]}"]:visible`)).toHaveCount(0);
      }
      await back.scrollIntoViewIfNeeded();
      await shot(page, `card-backs-deck-${look}`);
    }
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }
});
