import { test, expect, devices, type APIRequestContext, type Page } from "@playwright/test";
import { ownedLabel } from "../src/utils/ownedLabel";
import { brokenImagesInView, watchPage } from "./pageWatch";

// Card search and the card page, in a real browser, as each preview test
// user on desktop and phone sizes: find a card, add it to a throwaway
// collection from the Add picker, see "You have N", then "Your copies" on
// the card page. Uses Lightning Bolt from e2e/collections/seed-cards.mjs and
// cleans up its collection.
//
// E2E_SHOTS=<dir> saves screenshots there, in light and dark mode.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
const CARD = "Lightning Bolt";

type Ownership = {
  thisPrinting: number;
  anyPrinting: number;
  inDecks: { count: number }[];
};

async function signIn(page: Page, name: string) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((url) => url.pathname === "/");
  // Let the home page finish its own queries so their aborted fetches don't
  // count against this page.
  await page.waitForLoadState("networkidle");
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: null });
}

async function expectAllLoaded(page: Page, problems: string[]) {
  await page.waitForLoadState("networkidle");
  expect(await brokenImagesInView(page)).toEqual([]);
  expect(problems).toEqual([]);
}

/** A tRPC mutation through the signed-in browser's cookies. Inputs go through superjson. */
async function mutate<T>(request: APIRequestContext, path: string, input: unknown): Promise<T> {
  const response = await request.post(`/api/trpc/${path}`, { data: { json: input } });
  expect(response.ok(), `${path} status ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

async function owned(request: APIRequestContext, cardId: string): Promise<Ownership> {
  const input = encodeURIComponent(JSON.stringify({ json: { cardIds: [cardId] } }));
  const response = await request.get(`/api/trpc/card.owned?input=${input}`);
  expect(response.ok(), `card.owned status ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: Record<string, Ownership> } } };
  return body.result.data.json[cardId]!;
}

async function addFromSearch(page: Page, label: string, problems: string[]) {
  const name = `E2E search ${label} ${Date.now()}`;
  const collection = await mutate<{ id: string }>(page.request, "collection.create", { name, cards: [] });

  try {
    await page.goto("/search?q=bolt");
    await expect(page.getByRole("heading", { name: "Card search" })).toBeVisible();
    await expect(page.getByLabel("Search cards")).toHaveValue("bolt");
    const results = page.getByRole("list", { name: "Search results" });
    const tile = results.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Add ${CARD}` }) });
    await expect(tile).toHaveCount(1);
    await expectAllLoaded(page, problems);
    await shot(page, `${label}-search`);

    const href = await tile.getByRole("link", { name: CARD }).first().getAttribute("href");
    const cardId = href!.replace("/card/", "");
    const before = await owned(page.request, cardId);

    // Add one copy from the picker.
    await tile.getByRole("button", { name: `Add ${CARD}` }).click();
    const picker = page.getByRole("dialog", { name: `Add ${CARD}` });
    await expect(picker.getByRole("region", { name: "Collections" })).toBeVisible();
    await expect(picker.getByRole("region", { name: "Decks" })).toBeVisible();
    await shot(page, `${label}-picker`);
    await picker.getByRole("button", { name }).click();
    await expect(page.getByRole("status").filter({ hasText: `Added ${CARD} to ${name}` })).toBeVisible();
    await expect(picker).toHaveCount(0);

    const expected = ownedLabel({
      thisPrinting: before.thisPrinting + 1,
      anyPrinting: before.anyPrinting + 1,
      inDecks: before.inDecks,
    });
    await expect(tile).toContainText(expected!);

    // The card page lists the new collection under "Your copies".
    await tile.getByRole("link", { name: CARD }).last().click();
    await page.waitForURL(new RegExp(`/card/${cardId}$`));
    const copies = page.getByRole("region", { name: "Your copies" });
    await expect(copies).toBeVisible();
    await expect(copies).toContainText(expected!);
    await expect(copies.getByRole("link", { name })).toHaveAttribute("href", `/collection/${collection.id}`);
    await expect(copies.getByRole("button", { name: "Add to collection" })).toBeVisible();
    await expect(copies.getByRole("button", { name: "Add to deck" })).toBeVisible();
    // Still the card page it was: price block and printings.
    await expect(page.getByRole("region", { name: "Market price" })).toBeVisible();
    await copies.scrollIntoViewIfNeeded();
    await expectAllLoaded(page, problems);
    await shot(page, `${label}-card`);
  } finally {
    await mutate(page.request, "collection.softDelete", { collectionId: collection.id });
    await mutate(page.request, "collection.destroy", { collectionId: collection.id });
  }
}

async function signedOut(page: Page, label: string, problems: string[]) {
  await page.goto("/search?q=bolt");
  const results = page.getByRole("list", { name: "Search results" });
  await expect(results.getByRole("link", { name: CARD }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await expectAllLoaded(page, problems);
  await shot(page, `${label}-search`);

  await results.getByRole("link", { name: CARD }).last().click();
  await page.waitForURL(/\/card\//);
  const signInLink = page.getByRole("link", { name: "Sign in to track your copies" });
  await expect(signInLink).toBeVisible();
  expect(await signInLink.getAttribute("href")).toContain("/api/auth/signin?callbackUrl=");
  await expect(page.getByRole("region", { name: "Your copies" })).toHaveCount(0);
  await expectAllLoaded(page, problems);
  await shot(page, `${label}-card`);
}

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

const sizes = [
  { size: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  { size: "phone", use: pixel7 },
] as const;

for (const { size, use } of sizes) {
  test.describe(size, () => {
    test.use(use);

    test("signed out: search has no Add buttons and the card page offers sign in", async ({ page }) => {
      const problems = watchPage(page);
      await signedOut(page, `signed-out-${size}`, problems);
    });

    for (const user of TEST_USERS) {
      test(`${user} can add a search result to a collection and see it on the card page`, async ({ page }) => {
        test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
        const problems = watchPage(page);
        await signIn(page, user);
        await addFromSearch(page, `${user}-${size}`, problems);
      });
    }
  });
}
