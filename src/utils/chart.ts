import { type HistoryPoint } from "./price";

/** Milliseconds for a YYYY-MM-DD day (UTC midnight). */
export function dayMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

const SHORT_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const LONG_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** "Dec 1". */
export function formatShortDay(day: string): string {
  return SHORT_DAY.format(dayMs(day));
}

/** "Dec 1, 2026". */
export function formatLongDay(day: string): string {
  return LONG_DAY.format(dayMs(day));
}

/** Every day any series has a point on, oldest first, no repeats. */
export function unionDays(series: readonly (readonly HistoryPoint[])[]): string[] {
  const days = new Set<string>();
  for (const points of series) for (const point of points) days.add(point.day);
  return [...days].sort();
}

/**
 * A series' value on a day. With `step` (prices stored only on the days they
 * moved) it's the newest point on or before the day; otherwise only a point
 * on that very day counts. Null when there's none.
 */
export function valueAt(points: readonly HistoryPoint[], day: string, step: boolean): number | null {
  let found: number | null = null;
  for (const point of points) {
    if (point.day === day) return point.cents;
    if (point.day > day) break;
    if (step) found = point.cents;
  }
  return found;
}

/**
 * Three to five round values covering [min, max] for the y axis, in cents.
 * Steps are 1, 2 or 5 times a power of ten.
 */
export function niceTicks(min: number, max: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  let low = Math.min(min, max);
  let high = Math.max(min, max);
  if (low === high) {
    const pad = Math.max(Math.abs(low) * 0.1, 1);
    low -= pad;
    high += pad;
  }
  const rough = (high - low) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const start = Math.floor(low / step) * step;
  const ticks: number[] = [];
  for (let value = start; value < high + step; value += step) {
    ticks.push(Math.round(value));
    if (value >= high) break;
  }
  return ticks.length >= 2 ? ticks : [start, start + step];
}

/** Short dollar labels for an axis: "$0.25", "$12", "$1.2k". */
export function formatAxisUsd(cents: number): string {
  const dollars = cents / 100;
  const abs = Math.abs(dollars);
  if (abs >= 10_000) return `$${Math.round(dollars / 1000)}k`;
  if (abs >= 1000) return `$${(dollars / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (abs >= 10 || Number.isInteger(dollars)) return `$${Math.round(dollars)}`;
  return `$${dollars.toFixed(2)}`;
}
