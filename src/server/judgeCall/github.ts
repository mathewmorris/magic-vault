import { type GitHubConfig } from "./config";

/** GitHub's REST API, kept to the two calls Judge Call needs. */
const API = "https://api.github.com";

function headers(config: GitHubConfig) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${config.token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "magic-vault-judge-call",
  };
}

export type FiledIssue = { number: number; url: string };

export async function createIssue(
  config: GitHubConfig,
  issue: { title: string; body: string; labels: string[] },
  fetchImpl: typeof fetch = fetch,
): Promise<FiledIssue> {
  const post = (body: object) =>
    fetchImpl(`${API}/repos/${config.owner}/${config.repo}/issues`, {
      method: "POST",
      headers: { ...headers(config), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  let res = await post(issue);
  // 422 is GitHub refusing a field (most likely a label). File it without
  // labels rather than lose the report.
  if (res.status === 422) {
    res = await post({ title: issue.title, body: issue.body });
  }
  if (!res.ok) {
    throw new Error(`GitHub issue create failed: ${res.status}`);
  }
  const data = (await res.json()) as { number: number; html_url: string };
  return { number: data.number, url: data.html_url };
}

/** "fixed" when the issue was closed as completed, otherwise "open". */
export async function issueStatus(
  config: GitHubConfig,
  number: number,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: "open" | "fixed" | "closed"; closedAt: Date | null }> {
  const res = await fetchImpl(`${API}/repos/${config.owner}/${config.repo}/issues/${number}`, {
    headers: headers(config),
  });
  if (!res.ok) throw new Error(`GitHub issue read failed: ${res.status}`);
  const data = (await res.json()) as {
    state: string;
    state_reason?: string | null;
    closed_at?: string | null;
  };
  if (data.state !== "closed") return { status: "open", closedAt: null };
  const closedAt = data.closed_at ? new Date(data.closed_at) : new Date();
  // Closed as a duplicate or "not planned" isn't a fix.
  return {
    status: data.state_reason === "completed" || !data.state_reason ? "fixed" : "closed",
    closedAt,
  };
}
