import { findTestUser } from "~/server/previewLogin/testUsers";

/**
 * Where Judge Call reports go.
 *
 * JUDGE_CALL_GITHUB_TOKEN: a fine-grained GitHub token with Issues read and
 * write on the reports repo. Unset means reports are only saved in the
 * database (the default on previews and local dev).
 * JUDGE_CALL_GITHUB_REPO: "owner/name", defaults to mathewmorris/magic-vault.
 * JUDGE_CALL_GITHUB_ON_PREVIEW: "on" lets preview deploys and the preview
 * test users file real issues too. Anyone who opens a preview can sign in as
 * a test user, so without it a token that reaches previews (say one set for
 * "All Environments" in Vercel) still files nothing there.
 */
export const DEFAULT_REPORTS_REPO = "mathewmorris/magic-vault";

export type GitHubConfig = { token: string; owner: string; repo: string };

type Env = Record<string, string | undefined>;

export function githubConfig(env: Env = process.env): GitHubConfig | null {
  const token = env.JUDGE_CALL_GITHUB_TOKEN?.trim();
  if (!token) return null;
  const repoSetting = env.JUDGE_CALL_GITHUB_REPO?.trim();
  const full = repoSetting ? repoSetting : DEFAULT_REPORTS_REPO;
  const [owner, repo, ...rest] = full.split("/");
  if (!owner || !repo || rest.length > 0) return null;
  return { token, owner, repo };
}

/** Whether previews and test users may file real GitHub issues. */
export function previewFilingAllowed(env: Env = process.env): boolean {
  return env.JUDGE_CALL_GITHUB_ON_PREVIEW?.trim() === "on";
}

/**
 * The GitHub settings to file this user's report with, or null to keep it in
 * the database only. Previews and test users only file when
 * JUDGE_CALL_GITHUB_ON_PREVIEW is on.
 */
export function githubConfigFor(userId: string, env: Env = process.env): GitHubConfig | null {
  const config = githubConfig(env);
  if (!config) return null;
  // Any preview deploy, whether or not its test-user login is on, plus the
  // test users anywhere.
  const sandboxed = env.VERCEL_ENV === "preview" || findTestUser(userId) !== undefined;
  if (sandboxed && !previewFilingAllowed(env)) return null;
  return config;
}
