import { test, expect, devices, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";
import { MODE_COOKIE, THEMES, THEME_COOKIE, type ThemeId } from "../src/utils/theme/themes";

// The deck page's whole-card views (Reid's ask, Dec 2026): Cards view with a
// double-faced card that flips, and the List view's pop-out on hover (desktop)
// or tap (phone). Runs as Dana in each Late Shift look, on a deck it imports
// and destroys again. Needs the deckCardImages flag on (CI and previews) and
// the cards from e2e/collections/seed-cards.mjs, which production has too.
//
// Run in CI by decks.yml and on each preview by look-check.yml.
// E2E_LOOK_SHOTS=1 prints screenshots to the log as E2E_IMAGE lines and
// E2E_SHOTS=<dir> saves them as files.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const DELVER = "Delver of Secrets // Insectile Aberration";

const LIST = [
  "Commander",
  "1 Ragavan, Nimble Pilferer",
  "",
  "Deck",
  "1 Sol Ring",
  "1 Arcane Signet",
  "1 Command Tower",
  "1 Lightning Bolt",
  "1 Delver of Secrets",
  "1 Birds of Paradise",
  "1 Counterspell",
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

async function useLook(page: Page, look: ThemeId) {
  const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([
    { name: THEME_COOKIE, value: look, url: base },
    { name: MODE_COOKIE, value: "dark", url: base },
  ]);
}

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  await page.waitForLoadState("networkidle").catch(() => {});
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

/**
 * Vercel previews send a bare OPTIONS fetch to "/" on every page that gets
 * 400 back; it isn't our code (see look-check.spec.ts), so it isn't counted.
 */
function watch(page: Page) {
  const problems = watchPage(page);
  const probes = new Set<string>();
  page.on("response", (response) => {
    if (response.request().method() === "OPTIONS" && response.status() >= 400) probes.add(response.url());
  });
  return { problems, probes };
}

async function expectAllLoaded(page: Page, seen: ReturnType<typeof watch>) {
  await page.waitForLoadState("networkidle");
  expect(await brokenImagesInView(page)).toEqual([]);
  const real = seen.problems.filter(
    (problem) => ![...seen.probes].some((url) => problem.endsWith(` ${url}`) || problem.endsWith(`(${url})`)),
  );
  expect(real).toEqual([]);
}

/** Calls a tRPC procedure as the signed-in user (superjson wire format). */
async function trpc<T>(page: Page, procedure: string, input: unknown): Promise<T> {
  const response = await page.request.post(`/api/trpc/${procedure}`, { data: { json: input } });
  expect(response.ok(), `${procedure} answered ${response.status()}`).toBe(true);
  const body = (await response.json()) as { result: { data: { json: T } } };
  return body.result.data.json;
}

async function withDeck(page: Page, label: string, body: () => Promise<void>) {
  const deck = await trpc<{ id: string }>(page, "deck.create", { name: `E2E cards ${label}`, format: "commander" });
  try {
    await page.goto(`/deck/${deck.id}?import=1`);
    const panel = page.getByRole("region", { name: "Import a deck list" });
    await panel.getByLabel("Deck list").fill(LIST);
    await panel.getByRole("button", { name: "Preview" }).click();
    await panel.getByRole("button", { name: "Import 10 cards" }).click();
    await expect(page.getByRole("heading", { name: "Check the import" })).toBeHidden();
    await body();
  } finally {
    await trpc(page, "deck.softDelete", { deckId: deck.id });
    await trpc(page, "deck.destroy", { deckId: deck.id });
  }
}

for (const { id: look, name } of THEMES) {
  test.describe(name, () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test(`desktop: cards, a flip and the list pop-out in ${name}`, async ({ page }) => {
      const problems = watch(page);
      await useLook(page, look);
      await signIn(page, "Dana");

      await withDeck(page, `${look}-desktop`, async () => {
        const views = page.getByRole("group", { name: "View" });
        await expect(views.getByRole("button", { name: "Cards", exact: true })).toHaveAttribute("aria-pressed", "true");
        const front = page.getByRole("img", { name: `${DELVER} (front)` });
        await expect(front).toBeVisible();
        await expect(page.getByRole("img", { name: "Lightning Bolt", exact: true })).toBeVisible();
        await page.getByRole("heading", { name: /^Main deck/ }).scrollIntoViewIfNeeded();
        await expectAllLoaded(page, problems);
        await shot(page, `${look}-deck-cards`);

        // The double-faced card flips to its back and shows it.
        await page.getByRole("button", { name: `Show the back of ${DELVER} (Main deck)` }).click();
        const back = page.getByRole("img", { name: `${DELVER} (back)` });
        await expect(back).toBeVisible();
        await back.scrollIntoViewIfNeeded();
        await expectAllLoaded(page, problems);
        await shot(page, `${look}-deck-cards-flipped`);

        // The list pops the whole card out next to the name, both faces for Delver.
        await views.getByRole("button", { name: "List", exact: true }).click();
        const link = page.getByRole("link", { name: DELVER, exact: true });
        await link.scrollIntoViewIfNeeded();
        await link.hover();
        const peek = page.getByRole("tooltip", { name: `${DELVER} card` });
        await expect(peek.getByRole("img", { name: `${DELVER} (front)` })).toBeVisible();
        await expect(peek.getByRole("img", { name: `${DELVER} (back)` })).toBeVisible();
        await expect(peek.getByRole("img", { name: `${DELVER} (back)` })).toHaveCSS("opacity", "1");
        await expectAllLoaded(page, problems);
        await shot(page, `${look}-deck-list-hover`);

        // The pick sticks after a reload.
        await page.mouse.move(0, 0);
        await page.reload();
        await expect(views.getByRole("button", { name: "List", exact: true })).toHaveAttribute("aria-pressed", "true");
        await views.getByRole("button", { name: "Cards", exact: true }).click();
      });
    });
  });
}

// Pixel 7 sizes and touch, minus its browser pick, which can't change inside a describe.
const pixel7 = { ...devices["Pixel 7"] } as Partial<(typeof devices)[string]>;
delete pixel7.defaultBrowserType;

test.describe("phone", () => {
  test.use(pixel7);

  test("phone: cards and a tap in the list", async ({ page }) => {
    const problems = watch(page);
    const look = THEMES[0]!.id;
    await useLook(page, look);
    await signIn(page, "Dana");

    await withDeck(page, `${look}-phone`, async () => {
      await expect(page.getByRole("img", { name: "Lightning Bolt", exact: true })).toBeVisible();
      await page.getByRole("heading", { name: /^Main deck/ }).scrollIntoViewIfNeeded();
      await expectAllLoaded(page, problems);
      const wide = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        // What sticks out, so a failure says where to look.
        const over = [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > width + 1)
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} ${Math.round(el.getBoundingClientRect().right)}`);
        return { by: document.documentElement.scrollWidth - width, over };
      });
      expect(wide.by, `sideways scroll on the Cards view: ${wide.over.join(" | ")}`).toBeLessThanOrEqual(1);
      await shot(page, `${look}-phone-deck-cards`);

      await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List", exact: true }).click();
      await page.getByRole("link", { name: "Lightning Bolt", exact: true }).tap();
      const sheet = page.getByRole("dialog", { name: "Lightning Bolt" });
      await expect(sheet.getByRole("img", { name: "Lightning Bolt", exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/deck\//);
      await expectAllLoaded(page, problems);
      await shot(page, `${look}-phone-deck-list-tap`);
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toHaveCount(0);
    });
  });
});
