/**
 * What the deck page shows for each card, worked out in the browser from the
 * Card row deck.getById returns: art crop, front face cost and type, a price,
 * plus the search, sort and grouping the card list uses.
 */
import { smallImageUrl, type CardImageSource } from "~/utils/cardImage";
import { cardFinishes, defaultFinish, priceFor, type Finish } from "~/utils/price";
import { CARD_TYPE_GROUPS, cardTypeGroup, compareLandsFirst, compareTypes, type CardTypeGroup } from "./cardType";
import { type DeckBoard } from "./checkDeck";

/** The Card columns this file reads. */
export type DeckViewSource = {
  id: string;
  name: string;
  image_uris: unknown;
  card_faces: unknown;
  mana_cost: string | null;
  cmc: number | null;
  type_line: string | null;
  oracle_text: string | null;
  color_identity: unknown;
  finishes: unknown;
  artist: string | null;
  rarity: string | null;
  set: string | null;
  /** Prices live in CardPrice; getById includes them as `price.prices`. */
  price?: { prices: unknown } | null;
};

type Face = {
  image_uris?: { art_crop?: unknown; normal?: unknown } | null;
  mana_cost?: unknown;
  type_line?: unknown;
  oracle_text?: unknown;
  artist?: unknown;
};

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

function faces(card: Pick<DeckViewSource, "card_faces">): Face[] {
  return Array.isArray(card.card_faces) ? (card.card_faces as Face[]) : [];
}

/** Scryfall's art crop (no frame), or the front face's for a double-faced card. */
export function deckArtCrop(card: Pick<DeckViewSource, "image_uris" | "card_faces">): string | null {
  const images = card.image_uris as { art_crop?: unknown } | null;
  return text(images?.art_crop) ?? text(faces(card)[0]?.image_uris?.art_crop);
}

/**
 * The whole card, front then back: one normal-size image (488 x 680) per face
 * for double-faced cards, which Scryfall only gives per face, else the one
 * image. Split, adventure and flip cards have one image for the whole card.
 */
export function deckCardImages(card: CardImageSource): string[] {
  const images = card.image_uris as { normal?: unknown } | null;
  const whole = text(images?.normal);
  if (whole) return [whole];
  return faces(card)
    .map((face) => text(face.image_uris?.normal))
    .filter((url): url is string => url !== null);
}

const COLOR_ORDER = ["W", "U", "B", "R", "G"] as const;
export type ManaColor = (typeof COLOR_ORDER)[number];

/** Color identity letters in WUBRG order. */
export function deckColors(value: unknown): ManaColor[] {
  if (!Array.isArray(value)) return [];
  return COLOR_ORDER.filter((color) => value.includes(color));
}

/**
 * One copy's price in cents. A deck doesn't say which finish, so this is the
 * card's usual finish, or its other finishes when that one has no price.
 * Null when Scryfall has none at all.
 */
export function deckCardPrice(card: Pick<DeckViewSource, "finishes" | "price">): number | null {
  const prices = card.price?.prices ?? null;
  const first = defaultFinish(card.finishes);
  const order = [first, ...cardFinishes(card.finishes).filter((finish) => finish !== first)];
  for (const finish of order) {
    const cents = priceFor(prices, finish);
    if (cents !== null) return cents;
  }
  return null;
}

export type DeckCardView = {
  id: string;
  name: string;
  art: string | null;
  image: string | null;
  /** Normal-size images of the whole card, front first; two for double-faced cards, empty when there are none. */
  cardImages: string[];
  manaCost: string | null;
  manaValue: number;
  typeLine: string | null;
  oracleText: string | null;
  artist: string | null;
  colors: ManaColor[];
  priceCents: number | null;
  group: CardTypeGroup;
};

/** Double-faced cards take the front face's cost, type and artist, since Scryfall leaves those empty at the top. */
export function deckCardView(card: DeckViewSource): DeckCardView {
  const all = faces(card);
  const front = all[0];
  const typeLine = text(card.type_line) ?? text(front?.type_line);
  const oracle =
    text(card.oracle_text) ??
    (all.length > 0 ? all.map((face) => text(face.oracle_text)).filter(Boolean).join("\n") || null : null);
  return {
    id: card.id,
    name: card.name,
    art: deckArtCrop(card),
    image: smallImageUrl(card),
    cardImages: deckCardImages(card),
    manaCost: text(card.mana_cost) ?? text(front?.mana_cost),
    manaValue: card.cmc ?? 0,
    typeLine,
    oracleText: oracle,
    artist: text(card.artist) ?? text(front?.artist),
    colors: deckColors(card.color_identity),
    priceCents: deckCardPrice(card),
    group: cardTypeGroup(typeLine),
  };
}

export type DeckEntryView = { view: DeckCardView; count: number; board: DeckBoard };

/** Matches name, type line or rules text, ignoring case. Blank matches all. */
export function matchesQuery(view: DeckCardView, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return [view.name, view.typeLine, view.oracleText].some((field) => field?.toLowerCase().includes(needle));
}

export const DECK_SORTS = ["name", "manaValue", "price", "type", "lands"] as const;
export type DeckSort = (typeof DECK_SORTS)[number];

export const DECK_SORT_LABELS: Record<DeckSort, string> = {
  name: "Name",
  manaValue: "Mana value",
  price: "Price (high to low)",
  type: "Type",
  lands: "Lands first",
};

export function isDeckSort(value: unknown): value is DeckSort {
  return typeof value === "string" && (DECK_SORTS as readonly string[]).includes(value);
}

/** A sorted copy. Ties, and cards with no price, fall back to name order. */
export function sortDeckEntries<T extends { view: DeckCardView }>(entries: T[], sort: DeckSort): T[] {
  const byName = (a: T, b: T) => a.view.name.localeCompare(b.view.name);
  const compare: Record<DeckSort, (a: T, b: T) => number> = {
    name: byName,
    manaValue: (a, b) => a.view.manaValue - b.view.manaValue || byName(a, b),
    price: (a, b) => (b.view.priceCents ?? -1) - (a.view.priceCents ?? -1) || byName(a, b),
    type: (a, b) => compareTypes(a.view.typeLine, b.view.typeLine) || byName(a, b),
    lands: (a, b) => compareLandsFirst(a.view.typeLine, b.view.typeLine) || byName(a, b),
  };
  return [...entries].sort(compare[sort]);
}

/**
 * Entries split by card type in deck order, leaving out empty groups. Sorted
 * by lands, the Lands group moves to the front: otherwise the sort would do
 * nothing you can see while cards are grouped by type.
 */
export function groupByType<T extends { view: DeckCardView }>(
  entries: T[],
  sort: DeckSort = "name",
): { group: CardTypeGroup; entries: T[] }[] {
  const order: CardTypeGroup[] =
    sort === "lands" ? ["lands", ...CARD_TYPE_GROUPS.filter((group) => group !== "lands")] : [...CARD_TYPE_GROUPS];
  return order.flatMap((group) => {
    const inGroup = entries.filter((entry) => entry.view.group === group);
    return inGroup.length > 0 ? [{ group, entries: inGroup }] : [];
  });
}

/** Formats with a commander board. */
const COMMANDER_FORMATS = ["commander", "brawl", "oathbreaker"];

export function hasCommanderBoard(format: string): boolean {
  return COMMANDER_FORMATS.includes(format);
}

/** What each board is called, which depends a little on the format. */
export function boardLabel(board: DeckBoard, format: string): string {
  if (board === "commander") return "Commander";
  if (board === "main") return "Main deck";
  // Formats without a sideboard only show it for cards left there, which don't count.
  return hasSideboard(format) ? "Sideboard" : "Outside the deck";
}

/**
 * The boards cards can go on for this format, in page order. Commander only
 * shows for formats that have one, unless the deck already uses it.
 */
export function boardsFor(format: string, inUse: DeckBoard[] = []): DeckBoard[] {
  const commander = hasCommanderBoard(format) || inUse.includes("commander");
  // Commander, Brawl and Oathbreaker have no sideboard, so it only shows
  // when cards already sit there (an old maybe pile, or an import).
  const side = hasSideboard(format) || inUse.includes("side");
  return [...(commander ? (["commander"] as const) : []), "main" as const, ...(side ? (["side"] as const) : [])];
}

/**
 * Whether the format plays with a sideboard. The commander formats don't, so
 * their decks never offer it as a place to add or move cards.
 */
export function hasSideboard(format: string): boolean {
  return !hasCommanderBoard(format);
}

/**
 * Where cards can go from `from`: the other boards on show, minus the
 * sideboard in formats that don't have one. Cards already on it can still
 * move back out.
 */
export function moveTargetsFor(boards: DeckBoard[], from: DeckBoard, format: string): DeckBoard[] {
  return boards.filter((board) => board !== from && (board !== "side" || hasSideboard(format)));
}

/** The boards the add panel offers: the ones on show, minus a sideboard the format doesn't have. */
export function addTargetsFor(boards: DeckBoard[], format: string): DeckBoard[] {
  return boards.filter((board) => board !== "side" || hasSideboard(format));
}

export type DeckSummary = {
  /** Main deck plus commander, the way the decks list counts. */
  cards: number;
  sideboard: number;
  totalCents: number;
  /** Copies with no price, left out of the total. */
  unpriced: number;
  colors: ManaColor[];
};

/** Counts, value (main and commander) and color identity for the header line. */
export function deckSummary(entries: DeckEntryView[]): DeckSummary {
  const colors = new Set<ManaColor>();
  let cards = 0;
  let sideboard = 0;
  let totalCents = 0;
  let unpriced = 0;
  for (const { view, count, board } of entries) {
    // The sideboard is a maybe pile: it isn't counted in the deck's value or
    // colors, same as the deck tiles and the stats panel.
    if (board === "side") {
      sideboard += count;
      continue;
    }
    cards += count;
    if (view.priceCents === null) unpriced += count;
    else totalCents += view.priceCents * count;
    view.colors.forEach((color) => colors.add(color));
  }
  return { cards, sideboard, totalCents, unpriced, colors: COLOR_ORDER.filter((color) => colors.has(color)) };
}

/**
 * The finishes a deck copy can be marked as: non-foil plus the shiny ones the
 * card is printed in, or all three when the card has no list stored. Empty
 * for a card only printed non-foil, so there's nothing to pick.
 */
export function finishChoices(printed: Finish[]): Finish[] {
  const known: Finish[] = printed.length > 0 ? printed : ["nonfoil", "foil", "etched"];
  const shiny = known.filter((finish) => finish !== "nonfoil");
  return shiny.length === 0 ? [] : ["nonfoil", ...shiny];
}
