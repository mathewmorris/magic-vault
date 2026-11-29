/**
 * Snap mode's queue (see AiScanner): each card put down is snapped as soon
 * as the picture is good, and identified in the background, one at a time,
 * oldest first. These are the pure parts: the items, how they change, and
 * the one-line summary. AiScanner keeps the list in a ref and in state.
 *
 * An item holds its burst of frames only until it's been identified; after
 * that only the small thumbnail is left, so the list doesn't eat memory.
 */

import type { MatchOption } from "~/components/scan/ScanMatches";
import type { RearmReason } from "~/utils/recognition/liveTracking";
import type { RgbaImage } from "~/utils/recognition/preprocess";

export type SnapStatus = "queued" | "identifying" | "added" | "unsure" | "missed";

export type SnapItem = {
  /** Unique across the scanner's scans (shares the counter with them). */
  id: number;
  /** When it was snapped (epoch ms). */
  at: number;
  /** The burst, until it's been identified. Null after. */
  frames: RgbaImage[] | null;
  /** A small picture of the card as snapped, for checking what went in. */
  thumb: string | null;
  status: SnapStatus;
  /** The card it was added as ("added"). */
  option?: MatchOption;
  /** Best guesses first, to pick from ("unsure"). */
  candidates?: MatchOption[];
  /** The name read off the card, if any. */
  ocrName?: string | null;
  /** Times identification ran on it. */
  attempts: number;
  /** When identifying it last started (epoch ms), to show how long it's been going. */
  startedAt?: number;
  /** How long identifying it took, in ms, once it's done. */
  ms?: number;
  /** Why the tracker fired for it. A "swap" that turns out to be the same card as the last one isn't added again. */
  reason: RearmReason | "manual";
  /** Order of adds, so Undo can reach the last one. */
  addSeq?: number;
  /** Snapped from a soft picture: worked out as usual, but added only on a tap. */
  soft?: boolean;
  /** A short line to show with it: couldn't add, taken back out. */
  note?: string;
};

export type SnapAction =
  | { type: "snap"; item: SnapItem }
  | { type: "start"; id: number; at?: number }
  /** How long it took to work out, once it's done. */
  | { type: "timed"; id: number; ms: number }
  | { type: "added"; id: number; option: MatchOption; seq: number; candidates?: MatchOption[] }
  | { type: "unsure"; id: number; candidates: MatchOption[]; ocrName?: string | null; note?: string }
  | { type: "missed"; id: number; ocrName?: string | null; note?: string }
  /** Gone from the list: a duplicate, or cleared. */
  | { type: "drop"; id: number }
  /** Its copy was taken back out of the collection: back to picking. */
  | { type: "undone"; id: number }
  /** Clear everything that's done, keeping what's still waiting. */
  | { type: "clearDone" };

/** Most snaps waiting (queued or identifying) before snapping holds off, so frames don't pile up. */
export const MAX_WAITING_SNAPS = 4;

const update = (items: SnapItem[], id: number, change: (item: SnapItem) => SnapItem) =>
  items.map((item) => (item.id === id ? change(item) : item));

/** Items are kept in the order they were snapped, oldest first. */
export function snapReducer(items: SnapItem[], action: SnapAction): SnapItem[] {
  switch (action.type) {
    case "snap":
      return [...items, action.item];
    case "start":
      return update(items, action.id, (item) => ({
        ...item,
        status: "identifying",
        attempts: item.attempts + 1,
        startedAt: action.at ?? item.startedAt,
      }));
    case "timed":
      return update(items, action.id, (item) => ({ ...item, ms: action.ms }));
    case "added":
      return update(items, action.id, (item) => ({
        ...item,
        status: "added",
        frames: null,
        option: action.option,
        candidates: action.candidates ?? item.candidates,
        addSeq: action.seq,
        note: undefined,
      }));
    case "unsure":
      return update(items, action.id, (item) => ({
        ...item,
        status: "unsure",
        frames: null,
        candidates: action.candidates,
        ocrName: action.ocrName ?? item.ocrName ?? null,
        note: action.note,
      }));
    case "missed":
      return update(items, action.id, (item) => ({
        ...item,
        status: "missed",
        frames: null,
        ocrName: action.ocrName ?? item.ocrName ?? null,
        note: action.note,
      }));
    case "drop":
      return items.filter((item) => item.id !== action.id);
    case "undone":
      return update(items, action.id, (item) => {
        if (item.status !== "added") return item;
        const picked = item.option;
        const others = (item.candidates ?? []).filter((option) => option.id !== picked?.id);
        return {
          ...item,
          status: "unsure",
          option: undefined,
          addSeq: undefined,
          candidates: picked ? [picked, ...others] : others,
          note: "Took it back out. Pick the right one.",
        };
      });
    case "clearDone":
      return items.filter((item) => item.status === "queued" || item.status === "identifying");
  }
}

/** The next one to identify: the oldest still queued. */
export function nextQueued(items: SnapItem[]): SnapItem | null {
  return items.find((item) => item.status === "queued") ?? null;
}

/** Snaps not identified yet. */
export function waitingCount(items: SnapItem[]): number {
  return items.filter((item) => item.status === "queued" || item.status === "identifying").length;
}

/** The item added most recently, or null. */
export function lastAdded(items: SnapItem[]): SnapItem | null {
  let last: SnapItem | null = null;
  for (const item of items) {
    if (item.status === "added" && (last === null || (item.addSeq ?? 0) > (last.addSeq ?? 0))) last = item;
  }
  return last;
}

/** The most recent added item that was added as this card, for when its copy is taken out another way. */
export function lastAddedAs(items: SnapItem[], cardId: string): SnapItem | null {
  let last: SnapItem | null = null;
  for (const item of items) {
    if (item.status === "added" && item.option?.id === cardId && (last === null || (item.addSeq ?? 0) > (last.addSeq ?? 0)))
      last = item;
  }
  return last;
}

/**
 * The card the snap just before this one was added as, if it was. A "swap"
 * snap (the outline jumped without the card leaving) that comes out as the
 * same card is that card nudged, not a new one.
 */
export function previousCardId(items: SnapItem[], id: number): string | null {
  const index = items.findIndex((item) => item.id === id);
  if (index <= 0) return null;
  const previous = items[index - 1]!;
  return previous.status === "added" ? (previous.option?.id ?? null) : null;
}

export type SnapSummary = {
  snapped: number;
  added: number;
  toCheck: number;
  missed: number;
  working: number;
};

export function snapSummary(items: SnapItem[]): SnapSummary {
  const count = (status: SnapStatus) => items.filter((item) => item.status === status).length;
  return {
    snapped: items.length,
    added: count("added"),
    toCheck: count("unsure"),
    missed: count("missed"),
    working: count("queued") + count("identifying"),
  };
}

/** The average time a snap took to work out, in ms, or null before any is done. */
export function averageSnapMs(items: SnapItem[]): number | null {
  const times = items.map((item) => item.ms).filter((ms): ms is number => typeof ms === "number");
  return times.length ? times.reduce((sum, ms) => sum + ms, 0) / times.length : null;
}

/** "5 snapped, 3 added, 1 to check, 1 missed", plus how many are still being worked on. */
export function formatSnapSummary(summary: SnapSummary): string {
  const line = `${summary.snapped} snapped, ${summary.added} added, ${summary.toCheck} to check, ${summary.missed} missed`;
  return summary.working > 0 ? `${line}, ${summary.working} still going` : line;
}
