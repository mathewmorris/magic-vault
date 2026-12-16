/**
 * Works out how many copies of each deck card a user already owns, counting
 * every printing of the card (matched on Scryfall's oracle_id) across all of
 * their collections.
 */

export type OwnershipEntry = {
  /** oracle_id when the card has one, otherwise its card id. */
  key: string;
  name: string;
  /** The deck's card ids (printings) that share this key. */
  cardIds: string[];
  /**
   * Copies the deck uses in the main deck and commander board, across every
   * printing. Sideboard copies don't count: the sideboard is a maybe pile, same
   * as for the deck's value and colors.
   */
  needed: number;
  /** Copies the user owns in any printing, in any collection. */
  owned: number;
  /**
   * Of needed, how many are proxies: stand-ins that don't use an owned copy
   * (main deck and commander board, like needed).
   */
  proxies: number;
  /** Copies still to get: needed minus proxies minus owned, never below 0. */
  missing: number;
  /**
   * The user's other decks with this card, built decks first. count is the
   * real copies there (proxies left out), on any board. Empty when the user
   * owns no copies, since then none of theirs can be sitting there.
   */
  otherDecks: OtherDeck[];
  /** Real copies sitting in other built decks. */
  inBuiltDecks: number;
  /**
   * Printings you own that the deck doesn't list, most copies first. Only
   * there when you own one, with ownedByPrinting beside it.
   */
  otherPrintings?: OwnedPrinting[];
  /** Copies you own of each of the deck's own printings, by card id (0 left out). */
  ownedByPrinting?: Record<string, number>;
};

/** A printing you own: which set, and how many copies. */
export type OwnedPrinting = {
  cardId: string;
  count: number;
  set: string | null;
  setName: string | null;
  collectorNumber: string | null;
};

export type OtherDeck = { deckId: string; name: string; built: boolean; count: number };

export type DeckOwnership = {
  cards: OwnershipEntry[];
  /**
   * owned here only counts copies the deck needs, proxies included, so
   * owned + missing = needed. proxies and inOtherDecks are the part of owned
   * that is a stand-in or a copy sitting in another built deck.
   */
  totals: { needed: number; owned: number; missing: number; proxies: number; inOtherDecks: number };
};

/** One of the user's other decks' rows, with that deck's name and whether it's built. */
export type OtherDeckEntry = {
  deckId: string;
  name: string;
  built: boolean;
  cardId: string;
  count: number;
  proxies?: number;
};

/** Proxies on an entry, never more than its count or below 0. */
export function entryProxies(entry: { count: number; proxies?: number | null }): number {
  return Math.max(0, Math.min(entry.proxies ?? 0, entry.count));
}

/**
 * Copies of this deck's need that are owned but sitting in another built
 * deck: the owned copies it counts on, less the ones that are free.
 */
export function copiesInOtherDecks(entry: Pick<OwnershipEntry, "needed" | "proxies" | "owned" | "inBuiltDecks">, count = entry.needed, proxies = entry.proxies): number {
  const real = Math.max(0, count - Math.min(proxies, count));
  const counted = Math.min(entry.owned, real);
  const free = Math.max(0, entry.owned - entry.inBuiltDecks);
  return Math.max(0, counted - free);
}

type KeyedCard = { id: string; oracle_id: string | null };
type PrintedCard = KeyedCard & { set?: string | null; set_name?: string | null; collector_number?: string | null };

export function ownershipKey(card: KeyedCard): string {
  return card.oracle_id ? `oracle:${card.oracle_id}` : `card:${card.id}`;
}

/**
 * @param deckEntries the deck's rows (any board; sideboard rows get an entry so
 *   their owned count shows, but add nothing to needed)
 * @param deckCards Card rows for those entries; entries without one are skipped
 * @param collectionEntries the user's rows from their non-deleted collections
 * @param collectionCards Card rows for those collection entries, and for the
 *   other decks' entries
 * @param otherDeckEntries the user's rows from their other non-deleted decks
 */
export function computeOwnership(
  deckEntries: { cardId: string; count: number; board?: string; proxies?: number | null }[],
  deckCards: (KeyedCard & { name: string })[],
  collectionEntries: { cardId: string; count: number }[],
  collectionCards: PrintedCard[],
  otherDeckEntries: OtherDeckEntry[] = [],
): DeckOwnership {
  const deckCardsById = new Map(deckCards.map((card) => [card.id, card]));
  const byKey = new Map<string, OwnershipEntry>();

  for (const entry of deckEntries) {
    const card = deckCardsById.get(entry.cardId);
    if (!card) continue;

    const key = ownershipKey(card);
    const needed = entry.board === "side" ? 0 : entry.count;
    const proxies = entry.board === "side" ? 0 : entryProxies(entry);
    const existing = byKey.get(key);
    if (existing) {
      existing.needed += needed;
      existing.proxies += proxies;
      if (!existing.cardIds.includes(card.id)) existing.cardIds.push(card.id);
    } else {
      byKey.set(key, {
        key,
        name: card.name,
        cardIds: [card.id],
        needed,
        owned: 0,
        proxies,
        missing: 0,
        otherDecks: [],
        inBuiltDecks: 0,
      });
    }
  }

  const collectionKeys = new Map(collectionCards.map((card) => [card.id, ownershipKey(card)]));
  const collectionCardsById = new Map(collectionCards.map((card) => [card.id, card]));
  // Copies owned per printing, to tell the deck's printing from another one.
  const byPrinting = new Map<string, Map<string, number>>();
  for (const entry of collectionEntries) {
    const key = collectionKeys.get(entry.cardId);
    const owned = key ? byKey.get(key) : undefined;
    if (!key || !owned) continue;
    owned.owned += entry.count;
    const printings = byPrinting.get(key) ?? new Map<string, number>();
    printings.set(entry.cardId, (printings.get(entry.cardId) ?? 0) + entry.count);
    byPrinting.set(key, printings);
  }
  for (const [key, printings] of byPrinting) {
    const card = byKey.get(key);
    if (!card) continue;
    const others: OwnedPrinting[] = [];
    const here: Record<string, number> = {};
    for (const [cardId, count] of printings) {
      if (count <= 0) continue;
      if (card.cardIds.includes(cardId)) {
        here[cardId] = count;
        continue;
      }
      const printed = collectionCardsById.get(cardId);
      others.push({
        cardId,
        count,
        set: printed?.set ?? null,
        setName: printed?.set_name ?? null,
        collectorNumber: printed?.collector_number ?? null,
      });
    }
    if (others.length === 0) continue;
    card.otherPrintings = others.sort((a, b) => b.count - a.count || a.cardId.localeCompare(b.cardId));
    card.ownedByPrinting = here;
  }

  const elsewhere = new Map<string, Map<string, OtherDeck>>();
  for (const entry of otherDeckEntries) {
    const key = collectionKeys.get(entry.cardId);
    const card = key ? byKey.get(key) : undefined;
    const real = entry.count - entryProxies(entry);
    if (!key || !card || card.owned === 0 || real <= 0) continue;
    const decks = elsewhere.get(key) ?? new Map<string, OtherDeck>();
    const deck = decks.get(entry.deckId) ?? { deckId: entry.deckId, name: entry.name, built: entry.built, count: 0 };
    deck.count += real;
    decks.set(entry.deckId, deck);
    elsewhere.set(key, decks);
  }

  const cards = Array.from(byKey.values());
  const totals = { needed: 0, owned: 0, missing: 0, proxies: 0, inOtherDecks: 0 };
  for (const card of cards) {
    card.otherDecks = [...(elsewhere.get(card.key)?.values() ?? [])].sort(
      (a, b) => Number(b.built) - Number(a.built) || b.count - a.count || a.name.localeCompare(b.name),
    );
    card.inBuiltDecks = card.otherDecks.reduce((sum, deck) => sum + (deck.built ? deck.count : 0), 0);
    card.missing = Math.max(0, card.needed - card.proxies - card.owned);
    totals.needed += card.needed;
    totals.missing += card.missing;
    totals.owned += card.needed - card.missing;
    totals.proxies += card.proxies;
    totals.inOtherDecks += copiesInOtherDecks(card);
  }

  return { cards, totals };
}

/** "1 Sol Ring" lines for every card still missing, ready to paste into a store or list. */
export function formatMissingList(cards: Pick<OwnershipEntry, "name" | "missing">[]): string {
  return cards
    .filter((card) => card.missing > 0)
    .map((card) => `${card.missing} ${card.name}`)
    .join("\n");
}

/** "but 2 are proxies and 1 is in another deck", after the header's "Own X of Y". */
export function copiesCaveat(proxies: number, inOtherDecks: number): string {
  const parts: string[] = [];
  if (proxies > 0) parts.push(`${proxies} ${proxies === 1 ? "is a proxy" : "are proxies"}`);
  if (inOtherDecks > 0) parts.push(`${inOtherDecks} ${inOtherDecks === 1 ? "is" : "are"} in another deck`);
  return parts.length === 0 ? "" : `but ${parts.join(" and ")}`;
}

/**
 * Another printing you own that would cover this row's real copies, when the
 * row's own printing doesn't: the one to offer a switch to. Undefined when
 * the row's printing is fine or you own no other printing.
 */
export function ownedOtherPrinting(
  entry: Pick<OwnershipEntry, "otherPrintings" | "ownedByPrinting"> | undefined,
  cardId: string,
  realCopies: number,
): OwnedPrinting | undefined {
  const others = entry?.otherPrintings;
  if (!others || others.length === 0 || realCopies <= 0) return undefined;
  const here = entry?.ownedByPrinting?.[cardId] ?? 0;
  return here >= realCopies ? undefined : others[0];
}

/** "Masters 25 (A25) #141", or as much of it as the printing has. */
export function printingLabel(printing: Pick<OwnedPrinting, "set" | "setName" | "collectorNumber">): string {
  const set = printing.set ? printing.set.toUpperCase() : null;
  const name = printing.setName ? (set ? `${printing.setName} (${set})` : printing.setName) : set ?? "another set";
  return printing.collectorNumber ? `${name} #${printing.collectorNumber}` : name;
}
