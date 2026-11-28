/**
 * Numbers for a deck's stats panel: value, mana curve, colors, lands and
 * card types. Pure, so it runs the same in the browser and in tests.
 *
 * Everything but `sideboardCards` covers the main deck and the commander
 * board. The sideboard is counted on its own, since it isn't part of the
 * deck you shuffle up.
 */
import { CARD_TYPE_GROUPS, cardTypeGroup, type CardTypeGroup } from "~/utils/deck/cardType";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import { type OwnershipEntry } from "~/utils/deck/ownership";
import { defaultFinish, priceFor } from "~/utils/price";

/** The Card fields the stats read. A Prisma Card (with its price include) fits. */
export type DeckStatsCardFields = {
  id: string;
  name: string;
  mana_cost: string | null;
  cmc: number | null;
  type_line: string | null;
  oracle_text: string | null;
  color_identity: unknown;
  finishes: unknown;
  card_faces?: unknown;
  /** The CardPrice row, as `include: { price: { select: { prices: true } } }` gives it. */
  price?: { prices: unknown } | null;
  /** Scryfall's prices object, for callers that flatten the price row. */
  prices?: unknown;
};

export type DeckStatsCard = {
  card: DeckStatsCardFields;
  count: number;
  board: DeckBoard;
};

export const MANA_COLORS = ["W", "U", "B", "R", "G", "C"] as const;
export type ManaColor = (typeof MANA_COLORS)[number];

const WUBRG = ["W", "U", "B", "R", "G"] as const;

export const CURVE_LABELS = ["0", "1", "2", "3", "4", "5", "6", "7+"] as const;
export type CurveLabel = (typeof CURVE_LABELS)[number];

export type CurveBucket = { label: CurveLabel; count: number };

export type DeckStats = {
  /** Copies in the main deck and commander board. */
  totalCards: number;
  /** Copies on the sideboard. */
  sideboardCards: number;
  /** Sum of price × count over the priced cards, in cents. */
  totalCents: number;
  /** How many deck rows have no price for their finish. */
  unpriced: number;
  /** The priciest single copy in the deck. */
  topCard: { name: string; cents: number } | null;
  /** Non-land copies by mana value, 0 through 6 and then 7+. */
  curve: CurveBucket[];
  /** Mean mana value of the non-land copies, or null when there are none. */
  averageManaValue: number | null;
  /** Mana symbols in the costs, per copy. A hybrid symbol counts for each of its colors. */
  pips: Record<ManaColor, number>;
  /** Land copies. */
  lands: number;
  /** Land copies that can make each color. */
  sources: Record<ManaColor, number>;
  /** Copies in each deck section. */
  types: Record<CardTypeGroup, number>;
  /** The deck's colors in WUBRG order: the commanders' identity if there are any, otherwise every card's. */
  colorIdentity: string[];
};

function emptyColors(): Record<ManaColor, number> {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

type Face = { mana_cost?: unknown; oracle_text?: unknown };

function faces(card: Pick<DeckStatsCardFields, "card_faces">): Face[] {
  return Array.isArray(card.card_faces)
    ? card.card_faces.filter((face): face is Face => typeof face === "object" && face !== null)
    : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * The cost to count. Split cards keep both halves in mana_cost; double-faced
 * cards leave it empty and put each face's cost on the face, and only the
 * front one is cast from your hand.
 */
function manaCost(card: DeckStatsCardFields): string {
  if (card.mana_cost) return card.mana_cost;
  return str(faces(card)[0]?.mana_cost);
}

/** Rules text from every face, since a land can be either side of a modal card. */
function rulesText(card: Pick<DeckStatsCardFields, "oracle_text" | "card_faces">): string {
  if (card.oracle_text) return card.oracle_text;
  return faces(card)
    .map((face) => str(face.oracle_text))
    .join("\n");
}

/** The colors in one mana cost, per symbol: "{1}{W/U}{G}{G}" is W 1, U 1, G 2. */
export function countPips(cost: string): Record<ManaColor, number> {
  const pips = emptyColors();
  for (const match of cost.matchAll(/\{([^}]+)\}/g)) {
    const parts = (match[1] ?? "").toUpperCase().split("/");
    for (const part of new Set(parts)) {
      if ((MANA_COLORS as readonly string[]).includes(part)) pips[part as ManaColor] += 1;
    }
  }
  return pips;
}

const LAND_TYPE_COLORS: [RegExp, ManaColor][] = [
  [/\bPlains\b/, "W"],
  [/\bIslands?\b/, "U"],
  [/\bSwamps?\b/, "B"],
  [/\bMountains?\b/, "R"],
  [/\bForests?\b/, "G"],
];

/**
 * Which colors a land can make, from its rules text: the symbols after
 * "Add", "any color" for all five (narrowed to the deck's colors for "in
 * your commander's color identity"), and the basic land types a fetch land
 * can find. Card rows don't keep Scryfall's produced_mana, so this reads the
 * text instead. Lands it can't read (Evolving Wilds, Reflecting Pool) make
 * nothing here.
 */
export function landColors(
  card: Pick<DeckStatsCardFields, "oracle_text" | "card_faces">,
  deckIdentity: readonly string[] = WUBRG,
): Set<ManaColor> {
  const text = rulesText(card);
  const colors = new Set<ManaColor>();

  for (const clause of text.matchAll(/\badd\b([^.]*)/gi)) {
    const words = clause[1] ?? "";
    for (const symbol of words.matchAll(/\{([WUBRGC])\}/g)) {
      colors.add(symbol[1] as ManaColor);
    }
    if (/\bany (one )?colou?r\b/i.test(words)) {
      const commander = /commander'?s? colou?r identity/i.test(words);
      const pool = commander ? deckIdentity.filter((c) => (WUBRG as readonly string[]).includes(c)) : WUBRG;
      for (const color of pool) colors.add(color as ManaColor);
    }
  }

  for (const clause of text.matchAll(/search your library for an? ([^.]*?) card/gi)) {
    const wanted = clause[1] ?? "";
    for (const [pattern, color] of LAND_TYPE_COLORS) {
      if (pattern.test(wanted)) colors.add(color);
    }
  }

  return colors;
}

function sortIdentity(colors: Iterable<string>): string[] {
  const set = new Set(colors);
  return WUBRG.filter((color) => set.has(color));
}

/** One copy's price in cents: the printing's own non-foil price (or its only finish's). */
export function cardCents(card: Pick<DeckStatsCardFields, "price" | "prices" | "finishes">): number | null {
  const prices = card.price?.prices ?? card.prices ?? null;
  return priceFor(prices, defaultFinish(card.finishes));
}

function curveLabel(cmc: number): CurveLabel {
  const bucket = Math.min(7, Math.max(0, Math.floor(cmc)));
  return CURVE_LABELS[bucket]!;
}

export function deckStats(cards: readonly DeckStatsCard[]): DeckStats {
  const counted = cards.filter((entry) => entry.count > 0);
  const deck = counted.filter((entry) => entry.board !== "side");
  const commanders = deck.filter((entry) => entry.board === "commander");

  const identitySource = commanders.length > 0 ? commanders : deck;
  const colorIdentity = sortIdentity(identitySource.flatMap((entry) => stringArray(entry.card.color_identity)));

  const curveCounts = new Map<CurveLabel, number>(CURVE_LABELS.map((label) => [label, 0]));
  const pips = emptyColors();
  const sources = emptyColors();
  const types = Object.fromEntries(CARD_TYPE_GROUPS.map((group) => [group, 0])) as Record<CardTypeGroup, number>;

  let totalCards = 0;
  let totalCents = 0;
  let unpriced = 0;
  let topCard: DeckStats["topCard"] = null;
  let lands = 0;
  let manaValueSum = 0;
  let manaValueCopies = 0;

  for (const { card, count } of deck) {
    totalCards += count;

    const cents = cardCents(card);
    if (cents === null) {
      unpriced += 1;
    } else {
      totalCents += cents * count;
      if (!topCard || cents > topCard.cents) topCard = { name: card.name, cents };
    }

    const group = cardTypeGroup(card.type_line);
    types[group] += count;

    const cardPips = countPips(manaCost(card));
    for (const color of MANA_COLORS) pips[color] += cardPips[color] * count;

    if (group === "lands") {
      lands += count;
      for (const color of landColors(card, colorIdentity)) sources[color] += count;
    } else if (card.cmc !== null && Number.isFinite(card.cmc)) {
      const label = curveLabel(card.cmc);
      curveCounts.set(label, (curveCounts.get(label) ?? 0) + count);
      manaValueSum += card.cmc * count;
      manaValueCopies += count;
    }
  }

  const sideboardCards = counted
    .filter((entry) => entry.board === "side")
    .reduce((sum, entry) => sum + entry.count, 0);

  return {
    totalCards,
    sideboardCards,
    totalCents,
    unpriced,
    topCard,
    curve: CURVE_LABELS.map((label) => ({ label, count: curveCounts.get(label) ?? 0 })),
    averageManaValue: manaValueCopies > 0 ? manaValueSum / manaValueCopies : null,
    pips,
    lands,
    sources,
    types,
    colorIdentity,
  };
}

/** "Mana curve. 1 mana: 8, 2 mana: 5, 7+ mana: 1" for a screen reader, skipping empty buckets. */
export function curveSummary(curve: readonly CurveBucket[]): string {
  const parts = curve.filter((bucket) => bucket.count > 0).map((bucket) => `${bucket.label} mana: ${bucket.count}`);
  return parts.length === 0 ? "Mana curve. No spells yet" : `Mana curve. ${parts.join(", ")}`;
}

/**
 * What the missing copies would cost, priced at the cheapest priced printing
 * the deck uses for each card. Cards with no priced printing are counted in
 * `unpriced` instead.
 */
export function missingCost(
  missing: readonly Pick<OwnershipEntry, "cardIds" | "missing">[],
  cards: readonly DeckStatsCard[],
): { cents: number; unpriced: number } {
  const centsById = new Map<string, number | null>();
  for (const { card } of cards) centsById.set(card.id, cardCents(card));

  let cents = 0;
  let unpriced = 0;
  for (const entry of missing) {
    if (entry.missing <= 0) continue;
    const prices = entry.cardIds
      .map((id) => centsById.get(id))
      .filter((value): value is number => typeof value === "number");
    if (prices.length === 0) {
      unpriced += 1;
    } else {
      cents += Math.min(...prices) * entry.missing;
    }
  }
  return { cents, unpriced };
}
