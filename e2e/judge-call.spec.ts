import { test, expect, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

import { watchPage } from "./pageWatch";

// Judge Call, the in-app report button, in a real browser: hidden when signed
// out, and for each preview test user the whole chat, the screenshot, the
// saved report, the hourly limit and the "fixed" note. Run by the "Judge
// Call" CI job, which seeds a card (e2e/link-preview/seed-cards.mjs) so the
// screenshot has card art in it.
//
// No GitHub token in CI, so reports are saved to the database only.
// E2E_SHOTS=<dir> saves screenshots there.

const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const SHOTS = process.env.E2E_SHOTS;
// A card page by default, so the screenshot has card art in it. Somewhere
// with no seeded cards, set E2E_JUDGE_CALL_PAGE to another page.
const START_PAGE = process.env.E2E_JUDGE_CALL_PAGE ?? "/card/c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c";

const prisma = new PrismaClient();
test.afterAll(async () => {
  await prisma.$disconnect();
});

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

// Fixed ids from src/server/previewLogin/testUsers.ts.
const USER_IDS: Record<string, string> = {
  Nova: "preview-user-newcomer",
  Casey: "preview-user-collector",
  Dana: "preview-user-deckbuilder",
  Vic: "preview-user-vintage",
};

function userId(name: string) {
  const id = USER_IDS[name];
  if (!id) throw new Error(`no test user ${name}`);
  return id;
}

/** Opens Judge Call and walks the chat up to the send step. */
async function fillCall(page: Page, happened: string, expected: string) {
  await page.getByRole("button", { name: /^Judge Call/ }).click();
  const panel = page.getByRole("dialog", { name: "Judge Call" });
  // With Ask on (NEXT_PUBLIC_FEATURE_JUDGE_ASK), the panel opens on Ask and reports have their own tab.
  if (process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK === "on") {
    await panel.getByRole("button", { name: "Report", exact: true }).click();
  }
  await expect(panel.getByText("Judge here. What happened?")).toBeVisible();
  const input = panel.getByLabel("What happened?");
  await expect(input).toBeFocused();
  await input.fill(happened);
  await panel.getByRole("button", { name: "Next" }).click();
  await expect(panel.getByText(happened)).toBeVisible();
  await panel.getByLabel("What did you expect to happen?").fill(expected);
  await panel.getByRole("button", { name: "Next" }).click();
  return panel;
}

test("signed-out visitors don't get the Judge Call button", async ({ page }) => {
  await page.goto("/");
  // Previews say "Select user" there instead.
  await expect(page.getByRole("button", { name: /^(Sign in|Select user)$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Judge Call/ })).toHaveCount(0);
});

test.describe("as each test user", () => {
  test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
  test.describe.configure({ mode: "serial" });

  for (const name of TEST_USERS) {
    test(`${name} calls a judge`, async ({ page }) => {
      const id = userId(name);
      await prisma.judgeCall.deleteMany({ where: { userId: id } });

      const problems = watchPage(page);
      await signIn(page, name);
      await page.goto(START_PAGE);
      await page.waitForLoadState("networkidle");

      const happened = `${name}: the price chart didn't load`;
      const panel = await fillCall(page, happened, "A chart with the last month of prices");
      await shot(page, `judge-call-${name.toLowerCase()}-chat`);

      // A screenshot of the page comes with it, and can be left off.
      const preview = panel.getByRole("img", { name: "Screenshot that goes with the report" });
      await expect(preview).toBeVisible({ timeout: 15_000 });
      expect(await preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
      await expect(panel.getByLabel(/Include a screenshot/)).toBeChecked();
      // No token here, and test users never file without the preview switch.
      await expect(panel.getByText("Reports stay in Magic Vault for now. Nothing goes to GitHub.")).toBeVisible();
      await shot(page, `judge-call-${name.toLowerCase()}-confirm`);

      await panel.getByRole("button", { name: "Call the judge" }).click();
      await expect(panel.getByText(/Thanks, the call is in\. It's saved for review\./)).toBeVisible();
      await shot(page, `judge-call-${name.toLowerCase()}-sent`);

      // Saved with the page, browser and screenshot.
      const saved = await prisma.judgeCall.findFirstOrThrow({ where: { userId: id } });
      expect(saved.whatHappened).toBe(happened);
      expect(saved.expected).toBe("A chart with the last month of prices");
      expect(new URL(saved.pageUrl).pathname).toBe(START_PAGE);
      expect(saved.userAgent).toContain("Chrome");
      expect(saved.viewport).toMatch(/^\d+x\d+ @/);
      expect(saved.screenshot).toMatch(/^data:image\/jpeg;base64,/);
      expect(saved.issueNumber).toBeNull();

      // The screenshot link the issue uses works with its key and not without.
      const good = await page.request.get(`/api/judge-call/screenshot/${saved.id}?key=${saved.screenshotKey}`);
      expect(good.status()).toBe(200);
      expect(good.headers()["content-type"]).toBe("image/jpeg");
      const bad = await page.request.get(`/api/judge-call/screenshot/${saved.id}?key=nope`);
      expect(bad.status()).toBe(404);

      // It shows under Your calls as open.
      await panel.getByRole("button", { name: /^Your calls/ }).click();
      const list = panel.getByRole("list", { name: "Your Judge Calls" });
      await expect(list.getByText(happened)).toBeVisible();
      await expect(list.getByText("Open")).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      expect(problems).toEqual([]);
    });
  }

  test("a report sent without the screenshot has none", async ({ page }) => {
    const id = userId("Casey");
    await prisma.judgeCall.deleteMany({ where: { userId: id } });
    await signIn(page, "Casey");
    await page.goto("/collections");
    const panel = await fillCall(page, "Sort menu is stuck", "");
    await expect(panel.getByRole("img", { name: "Screenshot that goes with the report" })).toBeVisible({
      timeout: 15_000,
    });
    await panel.getByLabel(/Include a screenshot/).uncheck();
    await panel.getByRole("button", { name: "Call the judge" }).click();
    await expect(panel.getByText(/Thanks, the call is in/)).toBeVisible();
    const saved = await prisma.judgeCall.findFirstOrThrow({ where: { userId: id } });
    expect(saved.screenshot).toBeNull();
    expect(saved.expected).toBe("");
  });

  test("the sixth call in an hour is turned away", async ({ page }) => {
    const id = userId("Dana");
    await prisma.judgeCall.deleteMany({ where: { userId: id } });
    await signIn(page, "Dana");
    // Four from earlier this hour.
    await prisma.judgeCall.createMany({
      data: Array.from({ length: 4 }, (_, i) => ({
        userId: id,
        whatHappened: `earlier ${i}`,
        expected: "",
        pageUrl: "http://localhost:3000/",
      })),
    });

    let panel = await fillCall(page, "Fifth one", "");
    await panel.getByRole("button", { name: "Call the judge" }).click();
    await expect(panel.getByText(/Thanks, the call is in/)).toBeVisible();

    await panel.getByRole("button", { name: "Make another call" }).click();
    const input = panel.getByLabel("What happened?");
    await input.fill("Sixth one");
    await panel.getByRole("button", { name: "Next" }).click();
    await panel.getByRole("button", { name: "Next" }).click();
    await panel.getByRole("button", { name: "Call the judge" }).click();
    await expect(panel.getByRole("alert")).toContainText("lot of calls in an hour");
    await shot(page, "judge-call-rate-limit");
    expect(await prisma.judgeCall.count({ where: { userId: id } })).toBe(5);
    panel = page.getByRole("dialog", { name: "Judge Call" });
    await expect(panel).toBeVisible();
  });

  test("a fixed report shows up as a note for the reporter", async ({ page }) => {
    const id = userId("Vic");
    await prisma.judgeCall.deleteMany({ where: { userId: id } });
    await signIn(page, "Vic");
    await prisma.judgeCall.create({
      data: {
        userId: id,
        whatHappened: "Deck stats count lands twice",
        expected: "Each land once",
        pageUrl: "http://localhost:3000/decks",
        status: "fixed",
        fixedAt: new Date(),
      },
    });
    await page.reload();

    const button = page.getByRole("button", { name: "Judge Call (1 fixed)" });
    await expect(button).toBeVisible();
    await shot(page, "judge-call-fixed-dot");
    await button.click();
    const panel = page.getByRole("dialog", { name: "Judge Call" });
    await panel.getByRole("button", { name: /^Your calls \(1 fixed\)/ }).click();
    const list = panel.getByRole("list", { name: "Your Judge Calls" });
    await expect(list.getByText("Deck stats count lands twice")).toBeVisible();
    await expect(list.getByText("Fixed")).toBeVisible();
    await shot(page, "judge-call-fixed-list");

    // Seen once, the note goes away.
    await expect(page.getByRole("button", { name: "Judge Call", exact: true })).toBeVisible();
    const row = await prisma.judgeCall.findFirstOrThrow({ where: { userId: id } });
    expect(row.fixedSeenAt).not.toBeNull();
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("the chat fits the screen", async ({ page }) => {
      await signIn(page, "Nova");
      await page.goto(START_PAGE);
      const panel = await fillCall(page, "Phone check", "Fits");
      const box = await panel.boundingBox();
      const viewport = page.viewportSize();
      expect(box && viewport).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      await expect(panel.getByRole("button", { name: "Call the judge" })).toBeInViewport();
      await expect(panel.getByRole("img", { name: "Screenshot that goes with the report" })).toBeVisible({
        timeout: 15_000,
      });
      await shot(page, "judge-call-phone");

      // The screenshot is the phone's screen, not a desktop-sized page.
      const id = userId("Nova");
      await prisma.judgeCall.deleteMany({ where: { userId: id } });
      await panel.getByRole("button", { name: "Call the judge" }).click();
      await expect(panel.getByText(/Thanks, the call is in/)).toBeVisible();
      const saved = await prisma.judgeCall.findFirstOrThrow({ where: { userId: id } });
      expect(saved.viewport).toMatch(/^390x844 /);
      const picture = await page.request.get(`/api/judge-call/screenshot/${saved.id}?key=${saved.screenshotKey}`);
      expect(picture.status()).toBe(200);
      if (SHOTS) await writeFile(`${SHOTS}/judge-call-phone-screenshot.jpg`, await picture.body());
    });
  });
});
