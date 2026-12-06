/**
 * Which copies go into a collection when you add a deck to it from the deck
 * page (issue 157): every card the deck plays, or only the copies you don't
 * own yet in any collection (the same count as the red "need N" marks).
 *
 * Only the main deck and commander count. The sideboard is a maybe pile,
 * same as for the deck's value, colors and ownership.
 */

import { type DeckBoard } from "~/utils/deck/checkDeck";
import { type OwnershipEntry } from "~/utils/deck/ownership";
import { cardFinishes, defaultFinish, type Finish } from "~/utils/price";

export type DeckToCollectionMode = "missing" | "all";

export type DeckToCollectionEntry = {
  card: { id: string; name: string; finishes?: unknown };
  count: number;
  board: DeckBoard;
  finish?: Finish;
};

export type DeckToCollectionRow = {
  cardId: string;
  name: string;
  finish: Finish;
  quantity: number;
};

/** The deck entry's finish when the card comes in it, otherwise the card's usual finish. */
function finishFor(entry: DeckToCollectionEntry): Finish {
  const known = cardFinishes(entry.card.finishes);
  if (entry.finish && (known.length === 0 || known.includes(entry.finish))) return entry.finish;
  return defaultFinish(entry.card.finishes);
}

/**
 * @param entries the deck's rows, as the deck page has them
 * @param ownershipByCardId each deck card id's ownership entry (deck.ownership),
 *   needed only for "missing"
 */
export function deckToCollectionRows(
  entries: DeckToCollectionEntry[],
  ownershipByCardId: ReadonlyMap<string, Pick<OwnershipEntry, "key" | "missing">>,
  mode: DeckToCollectionMode,
): DeckToCollectionRow[] {
  // Commander first, then the main deck, each in the deck's own order.
  const played = [
    ...entries.filter((entry) => entry.board === "commander"),
    ...entries.filter((entry) => entry.board === "main"),
  ];

  // Copies still to hand out per ownership key. A card printed twice in the
  // deck shares one missing count, which goes to the first printing first.
  const left = new Map<string, number>();
  const rows = new Map<string, DeckToCollectionRow>();

  for (const entry of played) {
    if (entry.count <= 0) continue;

    let quantity = entry.count;
    if (mode === "missing") {
      const owned = ownershipByCardId.get(entry.card.id);
      if (!owned) continue;
      const remaining = left.get(owned.key) ?? owned.missing;
      quantity = Math.min(entry.count, remaining);
      left.set(owned.key, remaining - quantity);
    }
    if (quantity <= 0) continue;

    const finish = finishFor(entry);
    const rowKey = `${entry.card.id}\u0000${finish}`;
    const existing = rows.get(rowKey);
    if (existing) {
      existing.quantity += quantity;
    } else {
      rows.set(rowKey, { cardId: entry.card.id, name: entry.card.name, finish, quantity });
    }
  }

  return Array.from(rows.values());
}

/** Total copies in a list of rows. */
export function copiesIn(rows: Pick<DeckToCollectionRow, "quantity">[]): number {
  return rows.reduce((total, row) => total + row.quantity, 0);
}
