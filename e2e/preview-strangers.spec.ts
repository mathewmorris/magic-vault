import { expect, request as playwrightRequest, test, type APIResponse } from "@playwright/test";

/**
 * Previews are closed by Vercel's login, a setting on Vercel and not our code
 * (docs/adr/0003-previews-open-with-a-vercel-login.md). So nothing in a build
 * can prove it's on. This asks the real preview, from preview-check.yml: a
 * stranger has to be turned away everywhere, and CI's pass has to work.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

test.skip(!process.env.E2E_VERCEL_BYPASS, "needs a real preview behind Vercel's login");

/** No cookies at all, so CI's pass never gets a stranger in. */
const stranger = () => playwrightRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });

/** Vercel answered, not the app: a 401, or off to Vercel's own login. */
function expectTurnedAway(res: APIResponse, what: string) {
  const status = res.status();
  if (status !== 401) {
    expect([302, 303, 307, 308], `${what} answered ${status}`).toContain(status);
    expect(new URL(res.headers().location ?? "", baseURL).hostname, what).toBe("vercel.com");
  }
  expect(res.headers()["set-cookie"] ?? "", what).not.toContain("next-auth");
}

test("a stranger is sent to Vercel's login from every page, the picker and the API", async () => {
  const ctx = await stranger();
  for (const path of ["/", "/about", "/preview-login", "/decks", "/api/auth/session", "/api/trpc/card.search?input=%7B%7D"]) {
    expectTurnedAway(await ctx.get(path, { maxRedirects: 0 }), path);
  }
  const post = await ctx.post("/api/preview-login", { form: { userId: "preview-user-vintage" }, maxRedirects: 0 });
  expectTurnedAway(post, "picking a test user");
  await ctx.dispose();
});

test("a made-up key gets nothing", async () => {
  const ctx = await stranger();
  const headers = { "x-vercel-protection-bypass": "nope".repeat(8), "x-vercel-set-bypass-cookie": "true" };
  expectTurnedAway(await ctx.get("/about", { headers, maxRedirects: 0 }), "a made-up key");
  expectTurnedAway(await ctx.get("/about", { maxRedirects: 0 }), "the visit after it");
  await ctx.dispose();
});

test("CI's pass gets in", async ({ request }) => {
  expect((await request.get("/about", { maxRedirects: 0 })).status()).toBe(200);
});
