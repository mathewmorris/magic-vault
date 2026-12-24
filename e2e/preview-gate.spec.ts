import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from "@playwright/test";

/**
 * The preview gate (src/middleware.ts): anyone without a pass gets a closed
 * door on every path; a preview code gets a 30-day pass and the test-user
 * picker.
 *
 * Runs two places:
 * - preview-login-guard.yml, against a local build with the gate on, made-up
 *   codes (PREVIEW_PASSCODES) and a made-up automation key. E2E_GATE_CODE is
 *   one of those codes, typed with different caps to check that's forgiven.
 * - preview-check.yml, against the real preview, with only CI's automation key
 *   (E2E_PREVIEW_KEY): strangers are turned away, the key gets in.
 *
 * Everything here starts from a fresh context with no cookies, so the key
 * cookie the config sets up never gets a stranger in.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const automationKey = process.env.E2E_GATE_KEY ?? process.env.E2E_PREVIEW_KEY;
const code = process.env.E2E_GATE_CODE;

const SHOTS = process.env.E2E_SHOTS;

const HTML = { accept: "text/html,application/xhtml+xml" };
const NO_COOKIES = { cookies: [], origins: [] };

async function stranger(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL, storageState: NO_COOKIES });
}

async function strangersBrowser(browser: Browser): Promise<Page> {
  return (await browser.newContext({ baseURL, storageState: NO_COOKIES })).newPage();
}

test.describe("preview gate: strangers", () => {
  test.skip(!automationKey, "needs the automation key (E2E_GATE_KEY or E2E_PREVIEW_KEY)");

  test("get the closed door, with a code box, on pages, the picker and the API", async () => {
    const ctx = await stranger();
    for (const path of ["/", "/about", "/preview-login", "/decks", "/settings"]) {
      const res = await ctx.get(path, { headers: HTML, maxRedirects: 0 });
      expect(res.status(), path).toBe(401);
      const html = await res.text();
      expect(html, path).toContain("Closed for now");
      expect(html, path).toContain('name="code"');
    }
    const post = await ctx.post("/api/preview-login", { form: { userId: "preview-user-vintage" }, maxRedirects: 0 });
    expect(post.status()).toBe(401);
    expect(post.headers()["set-cookie"]).toBeUndefined();
    for (const path of ["/api/trpc/card.search?input=%7B%7D", "/api/auth/session", "/_next/static/x.js"]) {
      expect((await ctx.get(path, { maxRedirects: 0 })).status(), path).toBe(401);
    }
    await ctx.dispose();
  });

  test("a forged pass, a wrong code or a wrong key gets nothing", async () => {
    const ctx = await stranger();
    const forged = await ctx.get("/", {
      headers: { ...HTML, cookie: "mv_preview_pass=bWF0.9999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      maxRedirects: 0,
    });
    expect(forged.status()).toBe(401);

    const wrong = await ctx.post("/api/preview-pass", { form: { code: "not the code at all" }, maxRedirects: 0 });
    expect(wrong.status()).toBe(401);
    expect(await wrong.text()).toContain("That code didn't work");
    expect(wrong.headers()["set-cookie"]).toBeUndefined();

    const wrongKey = await ctx.get("/", { headers: { ...HTML, "x-preview-key": "nope-nope-nope-nope-nope-nope" }, maxRedirects: 0 });
    expect(wrongKey.status()).toBe(401);
    await ctx.dispose();
  });

  test("in a browser: a wrong code stays at the door and says so", async ({ browser }, testInfo) => {
    const page = await strangersBrowser(browser);
    await page.goto("/decks");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/door-${testInfo.project.name}.jpg`, type: "jpeg", quality: 82 });

    await page.getByLabel("Preview code").fill("nope, not it");
    await page.getByRole("button", { name: "Select user" }).click();
    await expect(page.getByText("That code didn't work")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Closed for now" })).toBeVisible();
    await page.context().close();
  });

  test("automation gets in with the key, in a header or a cookie", async () => {
    for (const key of [
      { "x-preview-key": automationKey! },
      { cookie: `mv_preview_key=${encodeURIComponent(automationKey!)}` },
    ]) {
      const ctx = await stranger();
      expect((await ctx.get("/about", { headers: { ...HTML, ...key }, maxRedirects: 0 })).status()).toBe(200);
      await ctx.dispose();
    }
  });
});

test.describe("preview gate: preview code", () => {
  test.skip(!code, "needs a preview code (E2E_GATE_CODE)");

  test("a right code gets a pass and lands on the picker", async () => {
    const ctx = await stranger();
    const res = await ctx.post("/api/preview-pass", { form: { code: code! }, maxRedirects: 0 });
    expect(res.status()).toBe(303);
    expect(new URL(res.headers().location ?? "", baseURL).pathname).toBe("/preview-login");
    expect(res.headers()["set-cookie"]).toContain("mv_preview_pass=");
    expect((await ctx.get("/about", { headers: HTML, maxRedirects: 0 })).status()).toBe(200);
    await ctx.dispose();
  });

  test("in a browser: code, pick Vic, then Select user goes back to the picker", async ({ browser }) => {
    const page = await strangersBrowser(browser);
    await page.goto("/decks");
    await page.getByLabel("Preview code").fill(code!);
    await page.getByRole("button", { name: "Select user" }).click();
    await page.waitForURL((url) => url.pathname === "/preview-login");
    await expect(page.getByRole("heading", { name: "Pick a test user" })).toBeVisible();
    // Next resizes the logo with a request of its own, which carries no pass.
    const logo = page.getByRole("img", { name: /^Logo/ });
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Sign in as Vic" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    const session = (await (await page.request.get("/api/auth/session")).json()) as { user?: { email?: string } };
    expect(session.user?.email).toBe("vic@preview.magic-vault.invalid");

    // Inside, the header offers Select user and never Sign in or Sign out.
    const selectUser = page.getByRole("button", { name: "Select user", exact: true });
    await expect(selectUser).toBeVisible();
    await expect(page.getByRole("button", { name: /^Sign (in|out)$/ })).toHaveCount(0);

    // Straight to the picker: no code again, no signing out first.
    await selectUser.click();
    await page.waitForURL((url) => url.pathname === "/preview-login");
    await expect(page.getByRole("heading", { name: "Pick a test user" })).toBeVisible();

    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Browse signed out" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    expect(await (await page.request.get("/api/auth/session")).json()).toEqual({});
    await expect(selectUser).toBeVisible();
    await page.context().close();
  });
});
