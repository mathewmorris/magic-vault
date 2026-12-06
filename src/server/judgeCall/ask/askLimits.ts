/**
 * How many questions one person can ask. Questions don't file anything, but
 * they reach Commander Spellbook and EDHREC, so a runaway tab shouldn't be
 * able to hammer them. Counted per server instance, which is plenty here.
 */
export const ASK_LIMITS = { perMinute: 6, perHour: 60, questionMax: 500 } as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const asked = new Map<string, number[]>();

/** Records a question and returns null, or says why this one has to wait. */
export function takeAskSlot(userId: string, now = Date.now()): string | null {
  const recent = (asked.get(userId) ?? []).filter((t) => now - t < HOUR);
  if (recent.filter((t) => now - t < MINUTE).length >= ASK_LIMITS.perMinute) {
    asked.set(userId, recent);
    return "Whoa, rapid fire! Give the judge a minute to catch up.";
  }
  if (recent.length >= ASK_LIMITS.perHour) {
    asked.set(userId, recent);
    return "That's a lot of questions for one hour. The judge needs a break, try again later.";
  }
  recent.push(now);
  asked.set(userId, recent);
  return null;
}

/** Forget every count (tests). */
export function resetAskSlots() {
  asked.clear();
}
