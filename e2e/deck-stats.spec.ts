import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// The deck stats panel on a real deck page. Builds its own deck through the
// tRPC API from cards that e2e/collections/seed-cards.mjs puts in the CI
// database, then deletes it.
//
// E2E_SHOTS=<dir> saves screenshots there.

const SHOTS = process.env.E2E_SHOTS;

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.use({ viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.waitForLoadState("networkidle");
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

async function cardId(request: APIRequestContext, name: string): Promise<string> {
  const input = encodeURIComponent(JSON.stringify({ json: { name, limit: 20 } }));
  const response = await request.get(`/api/trpc/card.search?input=${input}`);
  expect(response.ok(), `card.search for ${name} answered ${response.status()}`).toBe(true);
  const { items } = ((await response.json()) as TrpcResult<{ items: { id: string; name: string }[] }>).result.data.json;
  const card = items.find((item) => item.name === name);
  expect(card, `${name} is in the database`).toBeTruthy();
  return card!.id;
}

test("the deck page shows deck stats", async ({ page }) => {
  const problems = watchPage(page);
  await signIn(page, "Casey");
  const request = page.request;

  const deck = await mutate<{ id: string }>(request, "deck.create", { name: "E2E Deck stats", format: "modern" });
  try {
    const picks: [string, number][] = [
      ["Lightning Bolt", 4],
      ["Counterspell", 2],
      ["Sol Ring", 1],
      ["Command Tower", 2],
    ];
    for (const [name, copies] of picks) {
      const id = await cardId(request, name);
      for (let i = 0; i < copies; i += 1) {
        await mutate(request, "deck.addCard", { deckId: deck.id, cardId: id, board: "main" });
      }
    }

    await page.goto(`/deck/${deck.id}`);
    const stats = page.getByRole("region", { name: "Deck stats" });
    await expect(stats).toBeVisible();
    await expect(stats.getByText("Value", { exact: true })).toBeVisible();
    await expect(stats.getByText("Cards", { exact: true }).locator("..").filter({ hasText: "sideboard" })).toContainText("9");
    // Four Bolts and a Sol Ring at 1, two Counterspells at 2; Command Tower is a land.
    await expect(stats.getByRole("img", { name: /^Mana curve\. .*1 mana: 5/ })).toBeVisible();
    // Nine cards is far from a legal Modern deck, so the problems show.
    await expect(stats.locator("#deck-problems")).toContainText(/Not legal in Modern|Legal in Modern/);
    await expect(stats.getByText(/^You own/).first()).toBeVisible();

    await page.waitForLoadState("networkidle");
    expect(await brokenImagesInView(page)).toEqual([]);
    expect(problems).toEqual([]);
    if (SHOTS) await stats.screenshot({ path: `${SHOTS}/deck-stats.png` });
  } finally {
    await mutate(request, "deck.softDelete", { deckId: deck.id });
    // deck.destroy removes a soft-deleted deck for good.
    await mutate(request, "deck.destroy", { deckId: deck.id });
  }
});
