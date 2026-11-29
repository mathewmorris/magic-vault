/**
 * Where Judge Call reports go.
 *
 * JUDGE_CALL_GITHUB_TOKEN: a fine-grained GitHub token with Issues read and
 * write on the reports repo. Unset means reports are only saved in the
 * database (the default on previews and local dev).
 * JUDGE_CALL_GITHUB_REPO: "owner/name", defaults to mathewmorris/magic-vault.
 */
export const DEFAULT_REPORTS_REPO = "mathewmorris/magic-vault";

export type GitHubConfig = { token: string; owner: string; repo: string };

export function githubConfig(
  env: Record<string, string | undefined> = process.env,
): GitHubConfig | null {
  const token = env.JUDGE_CALL_GITHUB_TOKEN?.trim();
  if (!token) return null;
  const repoSetting = env.JUDGE_CALL_GITHUB_REPO?.trim();
  const full = repoSetting ? repoSetting : DEFAULT_REPORTS_REPO;
  const [owner, repo, ...rest] = full.split("/");
  if (!owner || !repo || rest.length > 0) return null;
  return { token, owner, repo };
}
