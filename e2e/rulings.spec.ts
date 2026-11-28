import { test, expect, type Page } from "@playwright/test";

// Rulings on the card page, in a real browser. Run by the "Rulings" CI job
// in two passes over the cards from its seed step:
//
//   E2E_RULINGS=live    before the rulings sync: the page asks Scryfall
//   E2E_RULINGS=synced  after `python sync.py apply-rulings`: the rulings come
//                       from the CardRuling table, in the server's HTML
//
// E2E_SHOTS=<dir> saves a screenshot of each card's rulings there.

const RULINGS_CARDS = {
  // Normal card, 9 rulings (the one Reid sent from Gatherer).
  hiveMind: "88d50518-5cfc-45de-a125-acabf97b8743",
  // Split card.
  fireIce: "f98f4538-5b5b-475d-b98f-49d01dae6f04",
  // Double-faced (transform) card.
  delver: "11bf83bb-c95b-4b4f-9a56-ce7a1816307a",
  // Reversible card: no oracle id at the top, only on each face.
  bloomvine: "081f2de5-251a-41c9-a62f-11487f54d355",
  // No rulings at all.
  forest: "32df22d3-9b65-4b43-80d9-e4c43575ec74",
};

const PHASE = process.env.E2E_RULINGS;
const SHOTS = process.env.E2E_SHOTS;
const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];

function rulings(page: Page) {
  return page.getByRole("region", { name: /^Rulings/ });
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  const section = rulings(page);
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
  await section.screenshot({ path: `${SHOTS}/${name}-section.png` });
}

/** Collects page errors and same-origin 5xx answers. */
function watchPage(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === new URL(page.url() || "http://x").origin && response.status() >= 500) {
      problems.push(`${response.status()} ${url.pathname}`);
    }
  });
  return problems;
}

test.describe("rulings before the first sync (from Scryfall)", () => {
  test.skip(PHASE !== "live", "set E2E_RULINGS=live");

  test("Hive Mind loads its rulings from Scryfall", async ({ page, request }) => {
    // Not in the server's HTML: the browser fetches them.
    const html = await (await request.get(`/card/${RULINGS_CARDS.hiveMind}`)).text();
    expect(html).not.toContain("effect is mandatory");

    const problems = watchPage(page);
    await page.goto(`/card/${RULINGS_CARDS.hiveMind}`);
    await expect(rulings(page).getByText(/effect is mandatory/)).toBeVisible();
    await expect(rulings(page).getByText(/Wizards of the Coast/).first()).toBeVisible();
    await shot(page, "live-hive-mind");
    expect(problems).toEqual([]);
  });
});

test.describe("rulings after the sync (from the database)", () => {
  test.skip(PHASE !== "synced", "set E2E_RULINGS=synced");

  test("Hive Mind's rulings come with the page, first few then all", async ({ page, request }) => {
    const html = await (await request.get(`/card/${RULINGS_CARDS.hiveMind}`)).text();
    expect(html).toContain("effect is mandatory");

    const problems = watchPage(page);
    await page.goto(`/card/${RULINGS_CARDS.hiveMind}`);
    const section = rulings(page);
    await expect(section.getByText(/effect is mandatory/)).toBeVisible();
    await expect(section.getByText("Oct 1, 2009 · Wizards of the Coast").first()).toBeVisible();
    await expect(section.getByRole("listitem")).toHaveCount(5);
    await shot(page, "hive-mind");

    const showAll = section.getByRole("button", { name: /^Show all \d+ rulings$/ });
    const total = Number(/\d+/.exec((await showAll.textContent()) ?? "")?.[0]);
    expect(total).toBeGreaterThan(5);
    await showAll.click();
    await expect(section.getByRole("listitem")).toHaveCount(total);
    await shot(page, "hive-mind-all");
    expect(problems).toEqual([]);
  });

  test("split card (Fire // Ice)", async ({ page }) => {
    await page.goto(`/card/${RULINGS_CARDS.fireIce}`);
    await expect(rulings(page).getByText(/To cast a split card/)).toBeVisible();
    await shot(page, "fire-ice");
  });

  test("double-faced card (Delver of Secrets)", async ({ page }) => {
    await page.goto(`/card/${RULINGS_CARDS.delver}`);
    await expect(rulings(page).getByRole("listitem").first()).toBeVisible();
    await expect(rulings(page).getByText("No rulings for this card.")).toHaveCount(0);
    await shot(page, "delver");
  });

  test("reversible card reads its faces' rulings (Bloomvine Regent)", async ({ page }) => {
    await page.goto(`/card/${RULINGS_CARDS.bloomvine}`);
    // The bulk file can order same-day rulings differently from the API, so
    // open the full list before looking for one.
    const section = rulings(page);
    await section.getByRole("button", { name: /^Show all \d+ rulings$/ }).click();
    await expect(section.getByText(/casts an omen card/)).toBeVisible();
    await shot(page, "bloomvine");
  });

  test("a card with no rulings says so", async ({ page }) => {
    await page.goto(`/card/${RULINGS_CARDS.forest}`);
    await expect(rulings(page).getByText("No rulings for this card.")).toBeVisible();
    await shot(page, "forest");
  });

  for (const name of TEST_USERS) {
    test(`rulings show for ${name}`, async ({ page }) => {
      test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
      const problems = watchPage(page);
      await page.goto("/preview-login");
      await page.getByRole("button", { name: new RegExp(name) }).click();
      await page.waitForURL((url) => url.pathname === "/");
      await page.goto(`/card/${RULINGS_CARDS.hiveMind}`);
      await expect(rulings(page).getByText(/effect is mandatory/)).toBeVisible();
      await page.goto(`/card/${RULINGS_CARDS.fireIce}`);
      await expect(rulings(page).getByText(/To cast a split card/)).toBeVisible();
      expect(problems).toEqual([]);
    });
  }
});
