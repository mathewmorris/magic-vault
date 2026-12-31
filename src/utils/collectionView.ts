import { compareLandsFirst, compareTypes, matchesType, type CardTypeGroup } from "./deck/cardType";
import { isFinish, priceFor, type Finish } from "./price";

/**
 * Sorting, filtering and totals for the collection page. Everything here
 * works on the list the cards query already sent, so changing a sort or a
 * filter never waits on the server.
 */

/** The fields of a collection entry these helpers read. */
export type ViewEntry = {
  card: {
    id: string;
    name: string;
    prices: unknown;
    colors: string[];
    rarity: string | null;
    set: string | null;
    collectorNumber: string | null;
    typeLine: string | null;
    setName?: string | null;
  };
  finish: string;
  count: number;
  addedAt: Date | string;
};

export const SORTS = ["recent", "name", "value", "color", "rarity", "set", "type", "lands"] as const;
export type Sort = (typeof SORTS)[number];

export const SORT_LABELS: Record<Sort, string> = {
  recent: "Recently added",
  name: "Name",
  value: "Price (high to low)",
  color: "Color",
  rarity: "Rarity",
  set: "Set",
  type: "Type",
  lands: "Lands first",
};

export function isSort(value: unknown): value is Sort {
  return SORTS.some((sort) => sort === value);
}

/** W U B R G, plus C for colorless and M for two or more colors. */
export const COLOR_FILTERS = ["W", "U", "B", "R", "G", "C", "M"] as const;
export type ColorFilter = (typeof COLOR_FILTERS)[number];

export const COLOR_NAMES: Record<ColorFilter, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
  M: "Multicolor",
};

export const RARITIES = ["mythic", "rare", "uncommon", "common"] as const;
export type Rarity = (typeof RARITIES)[number];

export const RARITY_LABELS: Record<string, string> = {
  mythic: "Mythic",
  rare: "Rare",
  uncommon: "Uncommon",
  common: "Common",
  special: "Special",
  bonus: "Bonus",
};

export type Filters = {
  query: string;
  colors: ColorFilter[];
  rarities: string[];
  foilsOnly: boolean;
  /** One card type, or null for all of them. */
  type: CardTypeGroup | null;
};

export const NO_FILTERS: Filters = { query: "", colors: [], rarities: [], foilsOnly: false, type: null };

export function hasFilters(filters: Filters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.colors.length > 0 ||
    filters.rarities.length > 0 ||
    filters.foilsOnly ||
    filters.type !== null
  );
}

const finishOf = (entry: ViewEntry): Finish => (isFinish(entry.finish) ? entry.finish : "nonfoil");

/** Price of one copy in cents, or null when Scryfall has none. */
export function unitPrice(entry: ViewEntry): number | null {
  return priceFor(entry.card.prices, finishOf(entry));
}

export const isFoil = (entry: ViewEntry) => finishOf(entry) !== "nonfoil";

function colorKey(colors: string[]): ColorFilter {
  if (colors.length === 0) return "C";
  if (colors.length > 1) return "M";
  return colors[0] as ColorFilter;
}

function matchesColors(entry: ViewEntry, wanted: ColorFilter[]): boolean {
  if (wanted.length === 0) return true;
  const colors = entry.card.colors;
  return wanted.some((color) => {
    if (color === "C") return colors.length === 0;
    if (color === "M") return colors.length > 1;
    return colors.includes(color);
  });
}

/** Lower case with accents taken off, so "Lim-Dul" finds "Lim-Dûl". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function matchesQuery(entry: ViewEntry, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(
    [entry.card.name, entry.card.typeLine, entry.card.set, entry.card.setName].filter(Boolean).join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

export function filterEntries<T extends ViewEntry>(entries: T[], filters: Filters): T[] {
  return entries.filter(
    (entry) =>
      matchesQuery(entry, filters.query) &&
      matchesColors(entry, filters.colors) &&
      (filters.rarities.length === 0 || filters.rarities.includes(entry.card.rarity ?? "")) &&
      (!filters.foilsOnly || isFoil(entry)) &&
      matchesType(entry.card.typeLine, filters.type),
  );
}

const COLOR_RANK: Record<ColorFilter, number> = { W: 0, U: 1, B: 2, R: 3, G: 4, M: 5, C: 6 };
const RARITY_RANK: Record<string, number> = { mythic: 0, special: 1, bonus: 1, rare: 2, uncommon: 3, common: 4 };

const byName = (a: ViewEntry, b: ViewEntry) => a.card.name.localeCompare(b.card.name);
const time = (value: Date | string) => new Date(value).getTime();

/** "12a" sorts after "12" and before "13". */
function collectorCompare(a: string | null, b: string | null): number {
  return (a ?? "").localeCompare(b ?? "", undefined, { numeric: true });
}

const COMPARE: Record<Sort, (a: ViewEntry, b: ViewEntry) => number> = {
  // Newest first, so what you just added is at the top.
  recent: (a, b) => time(b.addedAt) - time(a.addedAt),
  name: byName,
  // Unpriced cards go last.
  value: (a, b) => (unitPrice(b) ?? -1) - (unitPrice(a) ?? -1),
  color: (a, b) => COLOR_RANK[colorKey(a.card.colors)] - COLOR_RANK[colorKey(b.card.colors)],
  rarity: (a, b) => (RARITY_RANK[a.card.rarity ?? ""] ?? 5) - (RARITY_RANK[b.card.rarity ?? ""] ?? 5),
  set: (a, b) =>
    (a.card.set ?? "~").localeCompare(b.card.set ?? "~") ||
    collectorCompare(a.card.collectorNumber, b.card.collectorNumber),
  type: (a, b) => compareTypes(a.card.typeLine, b.card.typeLine),
  lands: (a, b) => compareLandsFirst(a.card.typeLine, b.card.typeLine),
};

/** A sorted copy; ties fall back to name so the order never jumps around. */
export function sortEntries<T extends ViewEntry>(entries: T[], sort: Sort): T[] {
  return [...entries].sort((a, b) => COMPARE[sort](a, b) || byName(a, b));
}

export type CollectionStats = {
  /** Every copy, counting each card's count. */
  cards: number;
  /** Distinct entries (a card in two finishes counts twice). */
  distinct: number;
  foils: number;
  totalCents: number;
  unpriced: number;
  /** Copies per color (a multicolor card counts toward each of its colors). */
  colors: Record<ColorFilter, number>;
  /** Copies per rarity. */
  rarities: Record<string, number>;
  /** The priciest single copy. */
  topCard: { name: string; cents: number } | null;
};

export function collectionStats(entries: ViewEntry[]): CollectionStats {
  const stats: CollectionStats = {
    cards: 0,
    distinct: entries.length,
    foils: 0,
    totalCents: 0,
    unpriced: 0,
    colors: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, M: 0 },
    rarities: {},
    topCard: null,
  };

  for (const entry of entries) {
    const { count } = entry;
    stats.cards += count;
    if (isFoil(entry)) stats.foils += count;

    const price = unitPrice(entry);
    if (price === null) {
      stats.unpriced += 1;
    } else {
      stats.totalCents += price * count;
      if (!stats.topCard || price > stats.topCard.cents) {
        stats.topCard = { name: entry.card.name, cents: price };
      }
    }

    const colors = entry.card.colors;
    if (colors.length === 0) stats.colors.C += count;
    if (colors.length > 1) stats.colors.M += count;
    for (const color of colors) {
      if (color in stats.colors) stats.colors[color as ColorFilter] += count;
    }

    const rarity = entry.card.rarity ?? "unknown";
    stats.rarities[rarity] = (stats.rarities[rarity] ?? 0) + count;
  }

  return stats;
}

/** The last few entries added, newest first. */
export function recentlyAdded<T extends ViewEntry>(entries: T[], limit = 6): T[] {
  return sortEntries(entries, "recent").slice(0, limit);
}

/** How many copies of each card (all finishes) the collection has. */
export function ownedCounts(entries: ViewEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { card, count } of entries) {
    counts.set(card.id, (counts.get(card.id) ?? 0) + count);
  }
  return counts;
}
