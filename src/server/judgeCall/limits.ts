/** How much one person can send, so nobody can flood the issue tracker. */
export const JUDGE_CALL_LIMITS = {
  perHour: 5,
  perDay: 20,
  textMax: 2000,
  urlMax: 2000,
  // A JPEG data URL; the client shrinks the picture to fit well under this.
  screenshotMax: 1_500_000,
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
