import { githubConfig } from "./config";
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

describe("rateLimitMessage", () => {
  test("lets normal use through", () => {
    expect(rateLimitMessage({ lastHour: 4, lastDay: 19 })).toBeNull();
  });

  test("stops at 5 an hour and 20 a day", () => {
    expect(rateLimitMessage({ lastHour: 5, lastDay: 5 })).toMatch(/hour/);
    expect(rateLimitMessage({ lastHour: 0, lastDay: 20 })).toMatch(/today/);
  });
});
