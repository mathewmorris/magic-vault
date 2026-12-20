import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

/**
 * The preview gate (src/middleware.ts): strangers get a closed door on every
 * path, people on PREVIEW_ACCESS_KEYS get in with their key.
 *
 * Runs two places:
 * - preview-login-guard.yml, against a local build with PREVIEW_GATE=on and
 *   made-up keys (E2E_GATE_KEY is one of them).
 * - look-check.yml, against the real preview (E2E_PREVIEW_KEY is CI's key).
 *
 * Every request here goes through a fresh context with no key header, so the
 * config's x-preview-key never leaks in.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const key = process.env.E2E_GATE_KEY ?? process.env.E2E_PREVIEW_KEY;

const HTML = { accept: "text/html,application/xhtml+xml" };

async function stranger(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL, extraHTTPHeaders: {} });
}

test.describe("preview gate", () => {
  test.skip(!key, "needs a listed key (E2E_GATE_KEY or E2E_PREVIEW_KEY)");

  test("tapping a ready-made link gets you in and hides the key", async ({ browser }) => {
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: {} });
    const page = await context.newPage();
    // /about is open to signed-out visitors, so nothing sends us on to sign in.
    await page.goto(`/about?preview_key=${encodeURIComponent(key!)}`);
    await page.waitForURL((url) => url.pathname === "/about");
    expect(page.url()).not.toContain("preview_key");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toHaveCount(0);

    // The pass sticks: a fresh visit with no key still gets in.
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toHaveCount(0);
    await context.close();
  });

  test("strangers get the closed door on pages, the login and the API", async () => {
    const ctx = await stranger();
    for (const path of ["/", "/preview-login", "/decks", "/card/lightning-bolt", "/settings"]) {
      const res = await ctx.get(path, { headers: HTML, maxRedirects: 0 });
      expect(res.status(), path).toBe(401);
      expect(await res.text(), path).toContain("Closed for now");
    }
    const post = await ctx.post("/api/preview-login", {
      form: { userId: "preview-user-vintage" },
      maxRedirects: 0,
    });
    expect(post.status()).toBe(401);
    expect(post.headers()["set-cookie"]).toBeUndefined();
    for (const path of ["/api/trpc/card.search?input=%7B%7D", "/api/auth/session", "/api/judge-call", "/_next/static/x.js"]) {
      const res = await ctx.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(401);
    }
    await ctx.dispose();
  });

  test("wrong keys and forged passes don't get in", async () => {
    const ctx = await stranger();
    const wrong = await ctx.get("/?preview_key=not-the-key-0123456789abcdef", { headers: HTML, maxRedirects: 0 });
    expect(wrong.status()).toBe(401);
    expect(await wrong.text()).toContain("Ask Mat for a fresh one");
    expect(wrong.headers()["set-cookie"]).toBeUndefined();

    const header = await ctx.get("/", { headers: { ...HTML, "x-preview-key": "nope" }, maxRedirects: 0 });
    expect(header.status()).toBe(401);

    const forged = await ctx.get("/", {
      headers: { ...HTML, cookie: "mv_preview_pass=mat.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      maxRedirects: 0,
    });
    expect(forged.status()).toBe(401);
    await ctx.dispose();
  });

  test("a link with the key hands out a pass and drops the key from the address", async () => {
    const ctx = await stranger();
    const link = await ctx.get(`/decks?preview_key=${encodeURIComponent(key!)}`, { headers: HTML, maxRedirects: 0 });
    expect(link.status()).toBe(303);
    const location = new URL(link.headers().location ?? "", baseURL);
    expect(location.pathname).toBe("/decks");
    expect(location.search).not.toContain("preview_key");
    expect(link.headers()["set-cookie"]).toContain("mv_preview_pass=");

    // The context keeps the cookie, so the site opens now.
    const home = await ctx.get("/", { headers: HTML, maxRedirects: 0 });
    expect(home.status()).toBe(200);
    await ctx.dispose();
  });

  test("the closed-door form takes the key", async ({ browser }) => {
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: {} });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toBeVisible();
    await expect(page.getByText(/ask Mat for a fresh one/)).toBeVisible();
    await page.getByText("Have a key?").click();
    await page.getByLabel("Your key").fill(key!);
    await page.getByRole("button", { name: "Go in" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toHaveCount(0);

    // Past the gate, the test-user picker works as before.
    await page.goto("/preview-login");
    await expect(page.getByRole("heading", { name: "Pick a test user" })).toBeVisible();
    await context.close();
  });

  test("automation gets in with the key header", async () => {
    const ctx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { "x-preview-key": key! } });
    const res = await ctx.get("/preview-login", { headers: HTML, maxRedirects: 0 });
    expect(res.status()).toBe(200);
    await ctx.dispose();
  });
});
