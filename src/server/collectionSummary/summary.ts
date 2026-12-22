/**
 * The maths behind GET /api/collection-summary: what a collection is worth
 * and which cards moved in price between two days. Pure, so it is tested
 * without a database. The route (src/app/api/collection-summary/route.ts)
 * fetches the rows and calls buildSummary.
 */

/** Price levels are every $50 (5000 cents), from $50 up. */
export const CROSSING_STEP_CENTS = 5000;
/** How many days back the "since" prices are taken from. */
export const COMPARE_DAYS = 3;
/** How many movers the summary lists. */
export const MAX_MOVERS = 3;

/** One collection entry (a card in one finish) with its price on each day. */
export type SummaryEntry = {
  name: string;
  setName: string;
  finish: string;
  count: number;
  /** Per-copy price on the as-of day, in cents, or null when it has none. */
  nowCents: number | null;
  /** Per-copy price on the earlier day, in cents, or null when it has none. */
  thenCents: number | null;
};

export type Mover = {
  name: string;
  setName: string;
  finish: string;
  count: number;
  cents: number;
  changeCents: number;
  crossedCents: number | null;
};

export type CollectionSummary = {
  asOf: string;
  totalCents: number;
  cardCount: number;
  priceChange: { since: string; cents: number };
  movers: Mover[];
};

/** "YYYY-MM-DD" for a Date, in UTC. */
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The day `days` before `day`, in UTC. */
export function daysBefore(day: Date, days: number): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - days));
}

/**
 * The multiple of $50 (from $50 up) that a price passed going from `from` to
 * `to`, in either direction, or null. A level counts as passed when the two
 * prices are on different sides of it, where "at or above" is one side: going
 * up, from < level <= to; going down, to < level <= from. If several were
 * passed, the last one: the highest going up, the lowest going down.
 */
export function crossedLevel(from: number, to: number): number | null {
  if (from === to) return null;
  const step = CROSSING_STEP_CENTS;
  if (to > from) {
    const level = Math.floor(to / step) * step;
    return level >= step && level > from ? level : null;
  }
  const level = (Math.floor(to / step) + 1) * step;
  return level >= step && level <= from ? level : null;
}

/**
 * Entries with a price on both days, compared per copy. The change is summed
 * over copies in the collection now, so adding cards never looks like a gain.
 */
export function buildSummary(input: {
  asOf: Date;
  totalCents: number;
  cardCount: number;
  entries: SummaryEntry[];
}): CollectionSummary {
  let change = 0;
  const movers: Mover[] = [];
  for (const entry of input.entries) {
    if (entry.nowCents === null || entry.thenCents === null) continue;
    const perCopy = entry.nowCents - entry.thenCents;
    change += perCopy * entry.count;
    if (perCopy === 0) continue;
    movers.push({
      name: entry.name,
      setName: entry.setName,
      finish: entry.finish,
      count: entry.count,
      cents: entry.nowCents,
      changeCents: perCopy,
      crossedCents: crossedLevel(entry.thenCents, entry.nowCents),
    });
  }
  movers.sort(
    (a, b) =>
      Math.abs(b.changeCents) - Math.abs(a.changeCents) ||
      a.name.localeCompare(b.name) ||
      a.setName.localeCompare(b.setName) ||
      a.finish.localeCompare(b.finish)
  );
  return {
    asOf: isoDay(input.asOf),
    totalCents: input.totalCents,
    cardCount: input.cardCount,
    priceChange: { since: isoDay(daysBefore(input.asOf, COMPARE_DAYS)), cents: change },
    movers: movers.slice(0, MAX_MOVERS),
  };
}
