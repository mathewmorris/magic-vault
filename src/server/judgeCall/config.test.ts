import { githubConfig, githubConfigFor } from "./config";
import { rateLimitMessage } from "./limits";

describe("githubConfig", () => {
  test("is off without a token", () => {
    expect(githubConfig({})).toBeNull();
    expect(githubConfig({ JUDGE_CALL_GITHUB_TOKEN: "  " })).toBeNull();
  });

  test("defaults to the Magic Vault repo", () => {
    expect(githubConfig({ JUDGE_CALL_GITHUB_TOKEN: "t" })).toEqual({
      token: "t",
      owner: "mathewmorris",
      repo: "magic-vault",
    });
  });

  test("takes another repo, and refuses a malformed one", () => {
    expect(githubConfig({ JUDGE_CALL_GITHUB_TOKEN: "t", JUDGE_CALL_GITHUB_REPO: "a/b" })).toEqual({
      token: "t",
      owner: "a",
      repo: "b",
    });
    expect(githubConfig({ JUDGE_CALL_GITHUB_TOKEN: "t", JUDGE_CALL_GITHUB_REPO: "a/b/c" })).toBeNull();
  });
});

describe("githubConfigFor", () => {
  const token = { JUDGE_CALL_GITHUB_TOKEN: "t" };

  test("real users in production file issues", () => {
    expect(githubConfigFor("user123", { ...token, VERCEL_ENV: "production" })).not.toBeNull();
    expect(githubConfigFor("user123", token)).not.toBeNull();
  });

  test("previews file nothing unless filing is turned on there", () => {
    const preview = { ...token, VERCEL_ENV: "preview" };
    expect(githubConfigFor("user123", preview)).toBeNull();
    expect(githubConfigFor("preview-user-collector", preview)).toBeNull();
    expect(githubConfigFor("preview-user-collector", { ...preview, JUDGE_CALL_GITHUB_ON_PREVIEW: "on" })).not.toBeNull();
  });

  test("test users file nothing anywhere unless filing is turned on", () => {
    for (const id of ["preview-user-newcomer", "preview-user-collector", "preview-user-deckbuilder", "preview-user-vintage"]) {
      expect(githubConfigFor(id, { ...token, VERCEL_ENV: "production" })).toBeNull();
    }
  });

  test("no token, nothing filed, flag or not", () => {
    expect(githubConfigFor("user123", { JUDGE_CALL_GITHUB_ON_PREVIEW: "on" })).toBeNull();
  });
});

describe("rateLimitMessage", () => {
  test("lets normal use through", () => {
    expect(rateLimitMessage({ lastHour: 4, lastDay: 19 })).toBeNull();
  });

  test("stops at 5 an hour and 20 a day", () => {
    expect(rateLimitMessage({ lastHour: 5, lastDay: 5 })).toMatch(/hour/);
    expect(rateLimitMessage({ lastHour: 0, lastDay: 20 })).toMatch(/today/);
  });
});
