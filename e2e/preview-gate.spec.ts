import { createHmac, randomUUID } from "node:crypto";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

/**
 * The preview gate (src/middleware.ts): strangers get a closed door on every
 * path; listed people sign in with their Magic Vault account.
 *
 * Runs two places:
 * - preview-login-guard.yml, against a local build that is both the preview
 *   (PREVIEW_GATE=on) and production's stand-in for tickets
 *   (PREVIEW_PASS_ISSUER_LOCAL=on). E2E_GATE_SECRET is that build's
 *   NEXTAUTH_SECRET, so the spec can write tickets the way production does,
 *   and E2E_GATE_EMAIL is on its PREVIEW_ALLOWED_EMAILS.
 * - look-check.yml, against the real preview, with only CI's automation key
 *   (E2E_PREVIEW_KEY): strangers are turned away, the key gets in.
 *
 * Every request here goes through a fresh context with no key header, so the
 * config's x-preview-key never leaks in.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const automationKey = process.env.E2E_GATE_KEY ?? process.env.E2E_PREVIEW_KEY;
const secret = process.env.E2E_GATE_SECRET;
const listedEmail = process.env.E2E_GATE_EMAIL;

const HTML = { accept: "text/html,application/xhtml+xml" };

async function stranger(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL, extraHTTPHeaders: {} });
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

/** A ticket exactly as production signs one (src/server/previewGate/ticket.ts). */
function ticketFor(email: string, { host = new URL(baseURL).host, ttl = 60 } = {}) {
  const body = b64url(JSON.stringify({ email, host, exp: Math.floor(Date.now() / 1000) + ttl, jti: randomUUID() }));
  const sig = createHmac("sha256", secret!).update(`magic-vault-preview-ticket:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

const callback = (ticket: string, next = "/about") =>
  `/api/preview-pass/callback?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(next)}`;

test.describe("preview gate: strangers", () => {
  test.skip(!automationKey, "needs the automation key (E2E_GATE_KEY or E2E_PREVIEW_KEY)");

  test("get the closed door, with a Sign in button, on pages, the login and the API", async () => {
    const ctx = await stranger();
    for (const path of ["/", "/about", "/preview-login", "/decks", "/settings"]) {
      const res = await ctx.get(path, { headers: HTML, maxRedirects: 0 });
      expect(res.status(), path).toBe(401);
      const html = await res.text();
      expect(html, path).toContain("Closed for now");
      expect(html, path).toContain("/api/preview-pass?to=");
    }
    const post = await ctx.post("/api/preview-login", { form: { userId: "preview-user-vintage" }, maxRedirects: 0 });
    expect(post.status()).toBe(401);
    expect(post.headers()["set-cookie"]).toBeUndefined();
    for (const path of ["/api/trpc/card.search?input=%7B%7D", "/api/auth/session", "/_next/static/x.js"]) {
      expect((await ctx.get(path, { maxRedirects: 0 })).status(), path).toBe(401);
    }
    await ctx.dispose();
  });

  test("a forged pass, a made-up ticket or a wrong key gets nothing", async () => {
    const ctx = await stranger();
    const forged = await ctx.get("/", {
      headers: { ...HTML, cookie: "mv_preview_pass=bWF0QGV4YW1wbGUuY29t.9999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      maxRedirects: 0,
    });
    expect(forged.status()).toBe(401);

    const fake = await ctx.get(callback("eyJlbWFpbCI6Im1hdEBleGFtcGxlLmNvbSJ9.AAAA"), { headers: HTML, maxRedirects: 0 });
    expect(fake.status()).toBe(401);
    expect(fake.headers()["set-cookie"]).toBeUndefined();

    const wrongKey = await ctx.get("/", { headers: { ...HTML, "x-preview-key": "nope-nope-nope-nope-nope-nope" }, maxRedirects: 0 });
    expect(wrongKey.status()).toBe(401);
    await ctx.dispose();
  });

  test("automation gets in with the key header", async () => {
    const ctx = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { "x-preview-key": automationKey! } });
    expect((await ctx.get("/about", { headers: HTML, maxRedirects: 0 })).status()).toBe(200);
    await ctx.dispose();
  });
});

test.describe("preview gate: signing in", () => {
  test.skip(!secret || !listedEmail, "needs the local stand-in for production (E2E_GATE_SECRET, E2E_GATE_EMAIL)");

  test("Sign in sends a signed-out visitor to the normal sign-in first", async () => {
    const ctx = await stranger();
    const to = `${baseURL}/decks`;
    const res = await ctx.get(`/api/preview-pass?to=${encodeURIComponent(to)}`, { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    expect(new URL(res.headers().location ?? "", baseURL).pathname).toBe("/api/auth/signin");

    const bounce = await ctx.get(`/api/preview-pass?to=${encodeURIComponent("https://evil.com/")}`, { maxRedirects: 0 });
    expect(bounce.status()).toBe(400);
    await ctx.dispose();
  });

  test("a listed account's ticket gets a pass, once", async () => {
    const ctx = await stranger();
    const ticket = ticketFor(listedEmail!);
    const first = await ctx.get(callback(ticket, "/about"), { headers: HTML, maxRedirects: 0 });
    expect(first.status()).toBe(303);
    expect(new URL(first.headers().location ?? "", baseURL).pathname).toBe("/preview-login");
    expect(first.headers()["set-cookie"]).toContain("mv_preview_pass=");
    expect((await ctx.get("/", { headers: HTML, maxRedirects: 0 })).status()).toBe(200);

    const again = await (await stranger()).get(callback(ticket), { headers: HTML, maxRedirects: 0 });
    expect(again.status()).toBe(401);
    expect(again.headers()["set-cookie"]).toBeUndefined();
    await ctx.dispose();
  });

  test("an account not on the list is told so and gets nothing", async () => {
    const ctx = await stranger();
    const res = await ctx.get(callback(ticketFor("stranger@example.com")), { headers: HTML, maxRedirects: 0 });
    expect(res.status()).toBe(401);
    expect(await res.text()).toContain("Ask Mat to add you");
    expect(res.headers()["set-cookie"]).toBeUndefined();
    await ctx.dispose();
  });

  test("a ticket for another preview or an old one gets nothing", async () => {
    const ctx = await stranger();
    for (const ticket of [
      ticketFor(listedEmail!, { host: "magic-vault-git-other-magicians.vercel.app" }),
      ticketFor(listedEmail!, { ttl: -5 }),
    ]) {
      const res = await ctx.get(callback(ticket), { headers: HTML, maxRedirects: 0 });
      expect(res.status()).toBe(401);
      expect(res.headers()["set-cookie"]).toBeUndefined();
    }
    await ctx.dispose();
  });

  test("in a browser, signing in lands on the test-user picker and the pass sticks", async ({ browser }) => {
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: {} });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

    await page.goto(callback(ticketFor(listedEmail!), "/about"));
    await page.waitForURL((url) => url.pathname === "/preview-login");
    expect(page.url()).not.toContain("ticket");
    await expect(page.getByRole("heading", { name: "Pick a test user" })).toBeVisible();
    await page.goto("/about");
    await expect(page.getByRole("heading", { name: "Closed for now" })).toHaveCount(0);
    await context.close();
  });
});
