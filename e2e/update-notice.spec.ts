import { test, expect, type Page } from "@playwright/test";
import { brokenImagesInView, watchPage } from "./pageWatch";

// The heads-up when a newer deploy is live (issue 133, Mat's Judge Call
// report). /api/version answers this deploy's id and no
// notice shows; then, with /api/version answering a newer id, the notice shows
// at the top, Later hides it, and it stays hidden for that deploy. Run in CI
// by look-check.yml with a made-up build id, and the first test on the real
// preview by preview-check.yml. E2E_SHOTS=<dir> saves screenshots,
// E2E_LOOK_SHOTS=1 prints them to the log.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";
const USER = process.env.E2E_USER ?? "Vic";

test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
test.skip(process.env.NEXT_PUBLIC_FEATURE_UPDATE_NOTICE === "off", "update notice flag is off");

async function shot(page: Page, name: string) {
  if (!SHOTS && !PRINT_SHOTS) return;
  const image = await page.screenshot({ type: "jpeg", quality: 82, ...(SHOTS ? { path: `${SHOTS}/${name}.jpg` } : {}) });
  if (PRINT_SHOTS) console.log(`E2E_IMAGE ${name} data:image/jpeg;base64,${image.toString("base64")}`);
}

async function signIn(page: Page) {
  await page.goto("/preview-login");
  await page.getByRole("button", { name: new RegExp(USER) }).click();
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

const notice = (page: Page) => page.getByRole("status", { name: "Update available" });

test("no notice while this deploy is the live one", async ({ page }) => {
  await signIn(page);
  const version = await page.request.get("/api/version");
  expect(version.ok()).toBe(true);
  expect(version.headers()["cache-control"]).toContain("no-store");
  const { id } = (await version.json()) as { id: string };
  expect(id, "the build has an id").not.toBe("");

  const checked = page.waitForResponse((response) => response.url().endsWith("/api/version"));
  await page.goto("/decks");
  await checked;
  await page.waitForLoadState("networkidle");
  await expect(notice(page)).toHaveCount(0);
});

for (const [label, size] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 393, height: 852 }],
] as const) {
  test(`a newer deploy shows the heads-up, and Later puts it away (${label})`, async ({ page }) => {
    await page.setViewportSize(size);
    await signIn(page);
    const problems = skipOptionsProbes(page, watchPage(page));
    await page.route("**/api/version", (route) => route.fulfill({ json: { id: "dpl_e2e_newer" } }));

    await page.goto("/decks");
    await expect(notice(page)).toBeVisible();
    await expect(notice(page)).toContainText("Refresh when you're ready");
    await page.waitForLoadState("networkidle");
    expect(await brokenImagesInView(page)).toEqual([]);
    await expect(notice(page).getByRole("button", { name: "Refresh" })).toBeVisible();
    // The card sits inside the screen, not past its edge.
    const box = await notice(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
    await shot(page, `update-notice-${label}`);

    await notice(page).getByRole("button", { name: "Later" }).click();
    await expect(notice(page)).toHaveCount(0);

    // Same newer deploy on the next page: still put away for this tab.
    await page.goto("/collections");
    await page.waitForLoadState("networkidle");
    await expect(notice(page)).toHaveCount(0);

    expect(problems()).toEqual([]);
  });
}
