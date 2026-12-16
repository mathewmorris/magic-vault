/** How much one person can send, so nobody can flood the issue tracker. */
export const JUDGE_CALL_LIMITS = {
  perHour: 5,
  perDay: 20,
  textMax: 2000,
  urlMax: 2000,
  // A JPEG data URL; the client shrinks the picture to fit well under this.
  screenshotMax: 1_500_000,
  // Caps for the whole site, so a pile of new accounts can't flood the
  // database or the public issue tracker. Reports past the filing cap are
  // still saved; they just don't become GitHub issues until the next day.
  siteSavedPerDay: 100,
  siteFiledPerDay: 25,
} as const;

/** Null when another report is fine, otherwise what to tell the reporter. */
export function rateLimitMessage(counts: { lastHour: number; lastDay: number }): string | null {
  if (counts.lastHour >= JUDGE_CALL_LIMITS.perHour) {
    return "That's a lot of calls in an hour. Give the judge a bit and try again later.";
  }
  if (counts.lastDay >= JUDGE_CALL_LIMITS.perDay) {
    return "You've hit today's limit for Judge Calls. Thanks for all of them! Try again tomorrow.";
  }
  return null;
}

/** Null when the site can take another report today, otherwise what to tell the reporter. */
export function siteLimitMessage(savedToday: number): string | null {
  if (savedToday >= JUDGE_CALL_LIMITS.siteSavedPerDay) {
    return "The judges are swamped today. Please try again tomorrow.";
  }
  return null;
}

/** Whether today's reports still have room to become GitHub issues. */
export function canFileToday(filedToday: number): boolean {
  return filedToday < JUDGE_CALL_LIMITS.siteFiledPerDay;
}
