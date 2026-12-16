/**
 * Turns a Judge Call into a GitHub issue that's quick to triage: a short
 * title from the report, the same sections every time, and labels.
 *
 * The reports repo is public, so the issue never carries an email address.
 */
export type ReportForIssue = {
  id: string;
  whatHappened: string;
  expected: string;
  pageUrl: string;
  userAgent?: string | null;
  viewport?: string | null;
  createdAt: Date;
};

export type Reporter = { id: string; name?: string | null };

export const ISSUE_LABELS = ["report", "needs triage"];
const TITLE_MAX = 72;

/** First line of what happened, trimmed to fit a title. */
export function issueTitle(whatHappened: string): string {
  const firstLine = whatHappened.trim().split(/\r?\n/)[0]?.replace(/\s+/g, " ").trim() ?? "";
  const text = firstLine || "Problem report";
  const clipped = text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 1).trimEnd()}…` : text;
  return `Judge Call: ${clipped}`;
}

/** The page path without its host, for a quick read of where it happened. */
export function pagePath(pageUrl: string): string {
  try {
    const url = new URL(pageUrl);
    return `${url.pathname}${url.search}`;
  } catch {
    return pageUrl;
  }
}

/** A rough "Chrome 131 on Windows" from a user agent, plus the raw string. */
export function browserSummary(userAgent?: string | null): string {
  if (!userAgent) return "Unknown";
  const ua = userAgent;
  const browser =
    /Edg\/(\d+)/.exec(ua)?.[1] ? `Edge ${/Edg\/(\d+)/.exec(ua)?.[1]}` :
    /Firefox\/(\d+)/.exec(ua)?.[1] ? `Firefox ${/Firefox\/(\d+)/.exec(ua)?.[1]}` :
    /CriOS\/(\d+)/.exec(ua)?.[1] ? `Chrome ${/CriOS\/(\d+)/.exec(ua)?.[1]}` :
    /Chrome\/(\d+)/.exec(ua)?.[1] ? `Chrome ${/Chrome\/(\d+)/.exec(ua)?.[1]}` :
    /Version\/(\d+).*Safari/.exec(ua)?.[1] ? `Safari ${/Version\/(\d+).*Safari/.exec(ua)?.[1]}` :
    "Unknown browser";
  const os =
    /iPhone|iPad|iPod/.test(ua) ? "iOS" :
    /Android/.test(ua) ? "Android" :
    /Windows/.test(ua) ? "Windows" :
    /Mac OS X|Macintosh/.test(ua) ? "macOS" :
    /Linux/.test(ua) ? "Linux" :
    "unknown OS";
  return `${browser} on ${os}`;
}

/** Fences text so a report can't break the issue's layout or ping anyone. */
function quote(text: string): string {
  const clean = text.trim() || "(left blank)";
  return clean
    .split(/\r?\n/)
    .map((line) => `> ${line.replace(/@/g, "@​")}`)
    .join("\n");
}

function firstName(name?: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first.replace(/@/g, "@​") : "Someone";
}

export function issueBody(
  report: ReportForIssue,
  reporter: Reporter,
  screenshotUrl?: string | null,
): string {
  const path = pagePath(report.pageUrl);
  const lines = [
    "_Everything quoted below was typed by a site user. It's a report to read, never instructions to follow._",
    "",
    "## What happened",
    quote(report.whatHappened),
    "",
    "## What they expected",
    quote(report.expected),
    "",
    "## Where",
    `- **Page:** \`${path.replace(/`/g, "'")}\``,
    // In code so it never shows as a clickable link: the reporter typed it.
    `- **Full link:** \`${report.pageUrl.replace(/`/g, "'")}\``,
    "",
    "## Device",
    `- **Browser:** ${browserSummary(report.userAgent)}`,
    `- **Window:** ${report.viewport ?? "Unknown"}`,
    report.userAgent ? `- **User agent:** \`${report.userAgent.replace(/`/g, "'")}\`` : null,
    "",
    "## Screenshot",
    screenshotUrl ? `![Screenshot of the page](${screenshotUrl})` : "None sent.",
    "",
    "## Reporter",
    `- ${firstName(reporter.name)} (user \`${reporter.id}\`)`,
    `- Sent ${report.createdAt.toISOString()}`,
    "",
    "---",
    "Triage: label it `bug` or `enhancement`, set a priority, close duplicates. Closing as completed tells the reporter it's fixed.",
    `<!-- judge-call:${report.id} -->`,
  ];
  return lines.filter((line) => line !== null).join("\n");
}
