import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { watchPage } from "./pageWatch";

// Judge Call's Ask tab (NEXT_PUBLIC_FEATURE_JUDGE_ASK=on), as each preview
// test user: the panel opens on Ask, a card question answers with the card,
// asking files nothing, an unknown question says how to name a card, and a
// question that sounds like a bug turns into a prefilled report. Needs the
// cards that e2e/link-preview/seed-cards.mjs seeds (Goblin Grenade, Delver
// of Secrets). Combos and EDHREC picks come from outside sites, so this only
// checks the parts that come from our own database.
// E2E_SHOTS=<dir> saves screenshots there.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
const USER_IDS: Record<string, string> = {
  Nova: "preview-user-newcomer",
  Casey: "preview-user-collector",
  Dana: "preview-user-deckbuilder",
  Vic: "preview-user-vintage",
};

const prisma = new PrismaClient();
test.afterAll(async () => {
  await prisma.$disconnect();
});

test.skip(process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK !== "on", "needs NEXT_PUBLIC_FEATURE_JUDGE_ASK=on in the build");
test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.describe.configure({ mode: "serial" });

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

async function openAsk(page: Page) {
  await page.getByRole("button", { name: /^Judge Call/ }).click();
  const panel = page.getByRole("dialog", { name: "Judge Call" });
  // The Ask tab comes first; the form's own Ask button is the last one.
  await expect(panel.getByRole("button", { name: "Ask", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByText(/Judge here\. Ask me about a card/)).toBeVisible();
  return panel;
}

async function ask(page: Page, question: string) {
  const panel = page.getByRole("dialog", { name: "Judge Call" });
  await panel.getByLabel("Ask the judge").fill(question);
  await panel.getByRole("button", { name: "Ask", exact: true }).last().click();
  await expect(panel.getByText("Checking the books...")).toHaveCount(0, { timeout: 20_000 });
}

for (const name of TEST_USERS) {
  test(`${name} asks about a card`, async ({ page }) => {
    const id = USER_IDS[name]!;
    const before = await prisma.judgeCall.count({ where: { userId: id } });
    const problems = watchPage(page);
    await signIn(page, name);
    await page.goto("/collections");
    await page.waitForLoadState("networkidle");

    const panel = await openAsk(page);
    await ask(page, "What does Goblin Grenade do?");
    const tile = panel.getByTestId("ask-card").filter({ hasText: "Goblin Grenade" });
    await expect(tile).toBeVisible();
    await expect(tile.getByRole("link", { name: /Goblin Grenade/ }).first()).toHaveAttribute(
      "href",
      "/card/c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c",
    );
    await expect(tile).toContainText("sacrifice a Goblin");
    await shot(page, `judge-ask-${name.toLowerCase()}-card`);

    // Bracketed names find a two-faced card by its front face.
    await ask(page, "Is [[Delver of Secrets]] legal in modern?");
    await expect(panel.getByTestId("ask-card").filter({ hasText: "Delver of Secrets" })).toBeVisible();
    await expect(panel.getByRole("list", { name: /Where Delver of Secrets/ })).toContainText(/modern/i);

    // Asking never files a report.
    expect(await prisma.judgeCall.count({ where: { userId: id } })).toBe(before);
    await page.keyboard.press("Escape");
    expect(problems).toEqual([]);
  });
}

test("a question with no card says how to name one", async ({ page }) => {
  await signIn(page, "Dana");
  await openAsk(page);
  await ask(page, "how do I get better at this game");
  await expect(page.getByText(/Name it in \[\[double brackets\]\]/)).toBeVisible();
});

test("a question that sounds like a bug becomes a prefilled report", async ({ page }) => {
  const id = USER_IDS.Casey!;
  await prisma.judgeCall.deleteMany({ where: { userId: id } });
  await signIn(page, "Casey");
  const panel = await openAsk(page);
  const problem = "the scan button doesn't work on my phone";
  await ask(page, problem);
  await panel.getByRole("button", { name: "Make it a report" }).click();

  await expect(panel.getByRole("button", { name: "Report", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByLabel("What happened?")).toHaveValue(problem);
  await shot(page, "judge-ask-report");
  await panel.getByRole("button", { name: "Next" }).click();
  await panel.getByRole("button", { name: "Next" }).click();
  await panel.getByRole("button", { name: "Call the judge" }).click();
  await expect(panel.getByText(/Thanks, the call is in/)).toBeVisible();
  const saved = await prisma.judgeCall.findFirstOrThrow({ where: { userId: id } });
  expect(saved.whatHappened).toBe(problem);

  // The question is still there on the Ask tab.
  await panel.getByRole("button", { name: "Ask", exact: true }).first().click();
  await expect(panel.getByText(problem)).toBeVisible();
});
