/**
 * The numbers behind a "deck run": scanning a whole deck against the clock,
 * with live stats as cards go in. Pure functions over the cards added so
 * far, so the scanner can recompute them on every add and every timer tick.
 *
 * Each add is one copy, so the same card added twice counts twice. An add
 * whose card hasn't loaded yet still counts toward the card count and the
 * pace, but not toward value, pips, curve or artists until it loads.
 */

import { defaultFinish, priceFor } from "~/utils/price";

/** The card fields the stats read (see the scan.runCards query). */
export type RunCardInfo = {
  id: string;
  name: string;
  mana_cost: string | null;
  cmc: number | null;
  type_line: string | null;
  colors: unknown; // Json, string[] like ["G"]
  artist: string | null;
  rarity: string | null;
  finishes: unknown; // Json, like ["nonfoil","foil"]
  frame_effects: string[];
  promo_types: string[];
  border_color: string | null;
  card_faces: unknown; // Json; DFC faces have their own mana_cost
  prices: unknown; // Scryfall prices object, or null
};

/** One card added during the run, with when it was added (epoch ms). */
export type RunAdd = { cardId: string; at: number };

/** Cards in a Commander deck. */
export const DECK_RUN_TARGET = 100;
/** The goal: the whole deck in 5 minutes. */
export const DECK_RUN_GOAL_MS = 5 * 60_000;

/** Pace isn't shown until at least this many cards are in... */
const PACE_MIN_CARDS = 2;
/** ...and at least this much time has gone by, so one quick add doesn't read as 600 a minute. */
const PACE_MIN_MS = 10_000;

export type Pips = { W: number; U: number; B: number; R: number; G: number };

export type DeckRunStats = {
  cards: number;
  elapsedMs: number;
  /** Cards a minute so far. Null until 2 cards are in and 10 seconds have gone by. */
  perMinute: number | null;
  /**
   * How long the whole run takes to reach the target at the current pace,
   * counted from the start. Once the target is reached, the actual time it
   * took. Otherwise null while the pace is null.
   */
  projectedMs: number | null;
  /** Whether projectedMs is within the goal. Null while projectedMs is null. */
  onPace: boolean | null;
  /** Sum of each copy's price in its default finish, in cents. */
  valueCents: number;
  /** Loaded copies with no price for their default finish. */
  unpriced: number;
  priciest: { name: string; cents: number } | null;
  /** Coloured mana symbols in mana costs, over all copies. */
  pips: Pips;
  /** Non-land copies by mana value: 0, 1, 2, 3, 4, 5 and 6 or more. */
  curve: number[];
  /** Copies by artist, most first, ties by name. */
  artists: { name: string; count: number }[];
  /** Copies with special art: borderless, showcase, extended art or full art. */
  specialArt: number;
};

const COLOURS = ["W", "U", "B", "R", "G"] as const;
type Colour = (typeof COLOURS)[number];

function isColour(value: string): value is Colour {
  return (COLOURS as readonly string[]).includes(value);
}

const emptyPips = (): Pips => ({ W: 0, U: 0, B: 0, R: 0, G: 0 });

/**
 * Coloured mana symbols in a mana cost: "{G}{G}{2}" is 2 G. A hybrid
 * "{G/W}" counts 1 for each colour, and "{2/G}" and phyrexian "{G/P}" count
 * 1 G. Generic, {X}, {C} and {S} count nothing. Case doesn't matter, and
 * anything that isn't a symbol is ignored.
 */
export function countPips(manaCost: string | null | undefined): Pips {
  const pips = emptyPips();
  if (typeof manaCost !== "string") return pips;
  for (const [, symbol = ""] of manaCost.matchAll(/\{([^}]*)\}/g)) {
    const colours = new Set(symbol.toUpperCase().split("/").filter(isColour));
    for (const colour of colours) pips[colour] += 1;
  }
  return pips;
}

/** The front face of a multi-face card, or null. */
function frontFace(card: RunCardInfo): Record<string, unknown> | null {
  if (!Array.isArray(card.card_faces)) return null;
  const face: unknown = card.card_faces[0];
  return typeof face === "object" && face !== null ? (face as Record<string, unknown>) : null;
}

/** The mana cost to count: the card's own, or its front face's when the card has none (DFCs). */
function manaCostOf(card: RunCardInfo): string | null {
  if (card.mana_cost !== null) return card.mana_cost;
  const cost = frontFace(card)?.mana_cost;
  return typeof cost === "string" ? cost : null;
}

/** Whether the card is a land, going by its front face when it has two ("Land // Creature"). */
function isLand(card: RunCardInfo): boolean {
  const typeLine = card.type_line ?? "";
  if (!typeLine.includes(" // ")) return typeLine.includes("Land");
  const faceType = frontFace(card)?.type_line;
  const front = typeof faceType === "string" ? faceType : typeLine.split(" // ")[0] ?? "";
  return front.includes("Land");
}

const SPECIAL_FRAMES = ["showcase", "extendedart", "fullart"];

function hasSpecialArt(card: RunCardInfo): boolean {
  return (
    card.border_color === "borderless" ||
    SPECIAL_FRAMES.some((kind) => card.frame_effects.includes(kind) || card.promo_types.includes(kind))
  );
}

/** When the run reached `target` cards, from the start, or null if it hasn't yet. */
function reachedTargetMs(adds: RunAdd[], startedAt: number, target: number): number | null {
  if (target <= 0 || adds.length < target) return null;
  const times = adds.map((add) => add.at).sort((a, b) => a - b);
  return Math.max(0, (times[target - 1] ?? startedAt) - startedAt);
}

export function deckRunStats(
  adds: RunAdd[],
  cards: ReadonlyMap<string, RunCardInfo>,
  startedAt: number,
  now: number,
  options?: { target?: number; goalMs?: number },
): DeckRunStats {
  const target = options?.target ?? DECK_RUN_TARGET;
  const goalMs = options?.goalMs ?? DECK_RUN_GOAL_MS;
  const count = adds.length;
  const elapsedMs = Math.max(0, now - startedAt);

  const perMinute =
    count >= PACE_MIN_CARDS && elapsedMs >= PACE_MIN_MS ? count / (elapsedMs / 60_000) : null;
  const projectedMs =
    reachedTargetMs(adds, startedAt, target) ??
    (perMinute === null ? null : (elapsedMs * target) / count);
  const onPace = projectedMs === null ? null : projectedMs <= goalMs;

  let valueCents = 0;
  let unpriced = 0;
  let priciest: DeckRunStats["priciest"] = null;
  const pips = emptyPips();
  const curve = [0, 0, 0, 0, 0, 0, 0];
  const artistCounts = new Map<string, number>();
  let specialArt = 0;

  for (const add of adds) {
    const card = cards.get(add.cardId);
    if (!card) continue;

    const cents = priceFor(card.prices, defaultFinish(card.finishes));
    if (cents === null) {
      unpriced += 1;
    } else {
      valueCents += cents;
      if (!priciest || cents > priciest.cents) priciest = { name: card.name, cents };
    }

    const cardPips = countPips(manaCostOf(card));
    for (const colour of COLOURS) pips[colour] += cardPips[colour];

    // Rows not yet synced have no mana value; leave them off the curve.
    if (!isLand(card) && card.cmc !== null) {
      const bucket = Math.min(6, Math.max(0, Math.floor(card.cmc)));
      curve[bucket] = (curve[bucket] ?? 0) + 1;
    }

    if (card.artist) artistCounts.set(card.artist, (artistCounts.get(card.artist) ?? 0) + 1);
    if (hasSpecialArt(card)) specialArt += 1;
  }

  const artists = [...artistCounts]
    .map(([name, n]) => ({ name, count: n }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    cards: count,
    elapsedMs,
    perMinute,
    projectedMs,
    onPace,
    valueCents,
    unpriced,
    priciest,
    pips,
    curve,
    artists,
    specialArt,
  };
}

/** A stopwatch time: "0:07", "4:07", "12:30", "1:02:03". Rounds down to the second. */
export function formatDuration(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

// ===== Keeping the run and its deck in step with what's been added =====

/** Copies per card id. */
function countIds(cardIds: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of cardIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

/**
 * What changed between two lists of added copies, as card ids, one per
 * copy: copies in `next` and not `prev`, and the other way round. Order
 * doesn't matter, so a copy taken out of the middle (a fixed guess) counts
 * the same as the last one undone.
 */
export function diffCards(
  prev: readonly { cardId: string }[],
  next: readonly { cardId: string }[],
): { added: string[]; removed: string[] } {
  const before = countIds(prev.map((entry) => entry.cardId));
  const after = countIds(next.map((entry) => entry.cardId));
  const added: string[] = [];
  const removed: string[] = [];
  for (const entry of next) {
    const left = before.get(entry.cardId) ?? 0;
    if (left > 0) before.set(entry.cardId, left - 1);
    else added.push(entry.cardId);
  }
  for (const entry of [...prev].reverse()) {
    const left = after.get(entry.cardId) ?? 0;
    if (left > 0) after.set(entry.cardId, left - 1);
    else removed.push(entry.cardId);
  }
  return { added, removed };
}

/**
 * The run's adds after some copies were added (at `at`) and some taken out.
 * A copy taken out drops that card's latest add, so the others keep their
 * times.
 */
export function applyRunChanges(
  adds: readonly RunAdd[],
  added: readonly string[],
  removed: readonly string[],
  at: number,
): RunAdd[] {
  const next = [...adds];
  for (const cardId of removed) {
    for (let i = next.length - 1; i >= 0; i--) {
      if (next[i]?.cardId === cardId) {
        next.splice(i, 1);
        break;
      }
    }
  }
  return [...next, ...added.map((cardId) => ({ cardId, at }))];
}

/**
 * What the run's deck still needs, given how many copies of each card this
 * run already put in it: +n copies to add, -n to take out. Cards in the
 * order they were first added, so the deck fills up the way you scanned.
 */
export function deckChanges(
  synced: ReadonlyMap<string, number>,
  adds: readonly RunAdd[],
): { cardId: string; delta: number }[] {
  const wanted = countIds(adds.map((add) => add.cardId));
  const ids = new Set([...wanted.keys(), ...synced.keys()]);
  const changes: { cardId: string; delta: number }[] = [];
  for (const cardId of ids) {
    const delta = (wanted.get(cardId) ?? 0) - (synced.get(cardId) ?? 0);
    if (delta !== 0) changes.push({ cardId, delta });
  }
  return changes;
}

/** A new run's deck name: "Deck run, Dec 1". */
export function defaultRunDeckName(date: Date): string {
  return `Deck run, ${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}
