import { expect, test } from "@playwright/test";

/**
 * Drives a real build of the app over HTTP to prove the test-user login is
 * only there when it should be. The workflow (preview-login-guard.yml) starts
 * the same build three ways and sets E2E_EXPECT_PREVIEW_LOGIN to match:
 *
 * - "off": VERCEL_ENV=production with PREVIEW_LOGIN=on, then VERCEL_ENV=preview
 *   without the flag. Every way in must be a 404 and no cookie may be set.
 * - "on": a real preview. The login works, but not from another site.
 */
const expected = process.env.E2E_EXPECT_PREVIEW_LOGIN;

test.describe("test-user login is refused", () => {
  test.skip(expected !== "off", "runs when the server should refuse the test login");

  test("the picker page is a 404", async ({ page }) => {
    const response = await page.goto("/preview-login");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Pick a test user")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Sign in as/ })).toHaveCount(0);
  });

  test("the API is a 404 for GET and POST and sets no cookie", async ({ request }) => {
    const get = await request.get("/api/preview-login", { maxRedirects: 0 });
    expect(get.status()).toBe(404);

    for (const userId of ["preview-user-vintage", "preview-user-newcomer"]) {
      const post = await request.post("/api/preview-login", { form: { userId }, maxRedirects: 0 });
      expect(post.status()).toBe(404);
      expect(post.headers()["set-cookie"]).toBeUndefined();
    }
  });

  test("spoofed host headers don't turn it on", async ({ request }) => {
    for (const headers of [
      { "x-forwarded-host": "magic-vault-git-x-magicians.vercel.app" },
      { "x-vercel-deployment-url": "magic-vault-abc-magicians.vercel.app" },
      { "x-vercel-env": "preview" },
    ]) {
      const post = await request.post("/api/preview-login", {
        form: { userId: "preview-user-vintage" },
        headers,
        maxRedirects: 0,
      });
      expect(post.status()).toBe(404);
      expect(post.headers()["set-cookie"]).toBeUndefined();
    }
  });

  test("Sign in doesn't point at the picker", async ({ request }) => {
    const response = await request.get("/api/auth/signin", { maxRedirects: 0 });
    expect(response.headers().location ?? "").not.toContain("preview-login");
  });

  test("the header keeps its normal Sign in", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Select user" })).toHaveCount(0);
  });

  test("nobody is signed in after trying", async ({ page }) => {
    await page.request.post("/api/preview-login", { form: { userId: "preview-user-vintage" }, maxRedirects: 0 });
    const session = await page.request.get("/api/auth/session");
    expect(await session.json()).toEqual({});
  });
});

test.describe("preview-only extras stay shut", () => {
  test.skip(expected === undefined, "runs in the preview login guard workflow");

  test("the cleanup cron refuses 'Bearer undefined' when no secret is set", async ({ request }) => {
    const response = await request.get("/api/collections/cleanup", {
      headers: { authorization: "Bearer undefined" },
    });
    expect(response.status()).toBe(401);
  });

  test("the API explorer is a 404", async ({ request }) => {
    const response = await request.get("/api/panel");
    expect(response.status()).toBe(404);
  });
});

test.describe("test-user login on a preview", () => {
  test.skip(expected !== "on", "runs when the server is a preview with the login on");

  test("a form posted from another site is refused", async ({ request }) => {
    const post = await request.post("/api/preview-login", {
      form: { userId: "preview-user-vintage" },
      headers: { origin: "https://evil.example" },
      maxRedirects: 0,
    });
    expect(post.status()).toBe(403);
    expect(post.headers()["set-cookie"]).toBeUndefined();
  });

  test("only the four test users can be picked", async ({ request }) => {
    const post = await request.post("/api/preview-login", { form: { userId: "some-real-user-id" }, maxRedirects: 0 });
    expect(post.status()).toBe(400);
    expect(post.headers()["set-cookie"]).toBeUndefined();
  });

  test("picking Vic signs in as Vic", async ({ page }) => {
    await page.goto("/preview-login");
    await page.getByRole("button", { name: "Sign in as Vic" }).click();
    await page.waitForURL("/");
    const session = await page.request.get("/api/auth/session");
    const body = (await session.json()) as { user?: { email?: string } };
    expect(body.user?.email).toBe("vic@preview.magic-vault.invalid");
  });
});
