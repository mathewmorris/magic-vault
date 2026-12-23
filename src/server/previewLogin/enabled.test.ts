import {
  isPreviewLoginAllowedFor,
  isPreviewLoginEnabled,
  isPreviewLoginOnHost,
  isProductionHost,
  isSameOriginPost,
  previewAuthPages,
} from "./enabled";

const ON = { VERCEL: "1", VERCEL_ENV: "preview", PREVIEW_LOGIN: "on", NODE_ENV: "production" };

describe("isPreviewLoginEnabled", () => {
  test("is on for Vercel preview deploys with the flag set", () => {
    expect(isPreviewLoginEnabled(ON)).toBe(true);
  });

  test("is off for the Vercel production deploy, even with the flag", () => {
    expect(isPreviewLoginEnabled({ ...ON, VERCEL_ENV: "production" })).toBe(false);
  });

  test("is off on a preview without the flag (fails closed)", () => {
    expect(isPreviewLoginEnabled({ VERCEL: "1", VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe(false);
    expect(isPreviewLoginEnabled({ VERCEL_ENV: "preview", PREVIEW_LOGIN: "true" })).toBe(false);
    expect(isPreviewLoginEnabled({ VERCEL_ENV: "preview", PREVIEW_LOGIN: "" })).toBe(false);
  });

  test("is off with the flag but no VERCEL_ENV (homelab, local builds)", () => {
    expect(isPreviewLoginEnabled({ PREVIEW_LOGIN: "on", NODE_ENV: "production" })).toBe(false);
    expect(isPreviewLoginEnabled({ NODE_ENV: "production" })).toBe(false);
  });

  test("is off for local dev and Vercel development", () => {
    expect(isPreviewLoginEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isPreviewLoginEnabled({ VERCEL_ENV: "development", PREVIEW_LOGIN: "on" })).toBe(false);
  });

  test("is case-sensitive, so lookalikes don't count", () => {
    expect(isPreviewLoginEnabled({ VERCEL_ENV: "Preview", PREVIEW_LOGIN: "on" })).toBe(false);
    expect(isPreviewLoginEnabled({ VERCEL_ENV: "preview ", PREVIEW_LOGIN: "on" })).toBe(false);
  });
});

describe("isPreviewLoginAllowedFor", () => {
  const req = (url: string) => new Request(url);

  test("allows preview hosts", () => {
    expect(isPreviewLoginAllowedFor(req("https://magic-vault-git-x-magicians.vercel.app/api/preview-login"), ON)).toBe(true);
    expect(isPreviewLoginAllowedFor(req("http://localhost:3000/api/preview-login"), ON)).toBe(true);
  });

  test("refuses every production host even if the env says preview", () => {
    for (const url of [
      "https://magic-vault.mathewmorris.com/api/preview-login",
      "https://MAGIC-VAULT.mathewmorris.com/api/preview-login",
      "https://magic-vault-magicians.vercel.app/api/preview-login",
      "https://magic-vault-git-main-magicians.vercel.app/api/preview-login",
    ]) {
      expect(isPreviewLoginAllowedFor(req(url), ON)).toBe(false);
    }
  });

  test("refuses when the env is off, whatever the host", () => {
    expect(
      isPreviewLoginAllowedFor(req("https://magic-vault-git-x-magicians.vercel.app/api/preview-login"), {
        VERCEL_ENV: "production",
      }),
    ).toBe(false);
  });

  test("isProductionHost ignores a port", () => {
    expect(isProductionHost("magic-vault.mathewmorris.com:443")).toBe(true);
    expect(isProductionHost("magic-vault-git-x-magicians.vercel.app")).toBe(false);
  });
});

describe("isPreviewLoginOnHost", () => {
  test("is on for preview hosts and off for production's, port or not", () => {
    expect(isPreviewLoginOnHost("magic-vault-git-x-magicians.vercel.app", ON)).toBe(true);
    expect(isPreviewLoginOnHost("magic-vault.mathewmorris.com", ON)).toBe(false);
    expect(isPreviewLoginOnHost("magic-vault.mathewmorris.com:443", ON)).toBe(false);
  });

  test("is off when the env is, whatever the host", () => {
    expect(isPreviewLoginOnHost("magic-vault-git-x-magicians.vercel.app", { ...ON, VERCEL_ENV: "production" })).toBe(false);
    expect(isPreviewLoginOnHost("magic-vault-git-x-magicians.vercel.app", { VERCEL_ENV: "preview" })).toBe(false);
    expect(isPreviewLoginOnHost(null, {})).toBe(false);
  });
});

describe("isSameOriginPost", () => {
  const url = "https://magic-vault-git-x-magicians.vercel.app/api/preview-login";
  const post = (origin?: string) =>
    new Request(url, { method: "POST", headers: origin === undefined ? {} : { origin } });

  test("allows the page's own form", () => {
    expect(isSameOriginPost(post("https://magic-vault-git-x-magicians.vercel.app"))).toBe(true);
    expect(isSameOriginPost(post())).toBe(true);
  });

  test("refuses a form posted from another site", () => {
    expect(isSameOriginPost(post("https://evil.example"))).toBe(false);
    expect(isSameOriginPost(post("https://magic-vault-git-y-magicians.vercel.app"))).toBe(false);
    expect(isSameOriginPost(post("null"))).toBe(false);
  });
});

describe("previewAuthPages", () => {
  test("previews send Sign in to the test user picker", () => {
    expect(previewAuthPages({ VERCEL_ENV: "preview", PREVIEW_LOGIN: "on" })).toEqual({ signIn: "/preview-login" });
  });

  test("everywhere else gets an empty object, never undefined", () => {
    // undefined overrides next-auth's own `pages` default and crashes /api/auth/signin.
    for (const env of [
      { VERCEL_ENV: "production", PREVIEW_LOGIN: "on" },
      { VERCEL_ENV: "preview" },
      { NODE_ENV: "production" },
      { NODE_ENV: "development" },
    ]) {
      const pages = previewAuthPages(env);
      expect(pages).toEqual({});
      expect(pages).not.toBeUndefined();
    }
  });
});
