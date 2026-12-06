import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";

/** Most card ids one `card.owned` call takes: a few search pages' worth. */
export const OWNED_MAX_CARDS = 200;

export type OwnedPlace = {
  /** Copies of any printing of the card here. */
  count: number;
  /** Copies of exactly this printing here. */
  thisPrinting: number;
};

export type OwnedCollection = OwnedPlace & { collectionId: string; name: string };
/** built: the deck is put together with real cards, so its copies are sitting in it. */
export type OwnedDeck = OwnedPlace & { deckId: string; name: string; built: boolean };

export type CardOwnership = {
  /** Copies of exactly this printing across the user's collections. */
  thisPrinting: number;
  /** Copies of any printing of the same card (same oracle_id) across the user's collections. */
  anyPrinting: number;
  /** Collections holding any printing of the card, most copies first. */
  inCollections: OwnedCollection[];
  /** Decks holding any printing of the card, on any board, most copies first. */
  inDecks: OwnedDeck[];
};

type Entry = { cardId: string; count: number; placeId: string; name: string; built?: boolean };

function addTo<T extends OwnedPlace>(
  places: Map<string, T>,
  key: string,
  make: () => T,
  count: number,
  samePrinting: boolean,
) {
  const place = places.get(key) ?? make();
  place.count += count;
  if (samePrinting) place.thisPrinting += count;
  places.set(key, place);
}

const byCount = (a: OwnedPlace & { name: string }, b: OwnedPlace & { name: string }) =>
  b.count - a.count || a.name.localeCompare(b.name);

/**
 * Sums entries for each asked-for card. An entry counts toward a card when
 * it's the same printing or another printing with the same oracle_id.
 */
export function summarizeOwnership(
  cardIds: readonly string[],
  oracleOf: ReadonlyMap<string, string | null>,
  collectionEntries: readonly Entry[],
  deckEntries: readonly Entry[],
): Record<string, CardOwnership> {
  const result: Record<string, CardOwnership> = {};
  // Cards sharing a printing key: the oracle_id, or the card's own id without one.
  const keyOf = (cardId: string) => oracleOf.get(cardId) ?? `id:${cardId}`;

  for (const cardId of cardIds) {
    const key = keyOf(cardId);
    const collections = new Map<string, OwnedCollection>();
    const decks = new Map<string, OwnedDeck>();
    let thisPrinting = 0;
    let anyPrinting = 0;

    for (const entry of collectionEntries) {
      if (keyOf(entry.cardId) !== key) continue;
      const same = entry.cardId === cardId;
      anyPrinting += entry.count;
      if (same) thisPrinting += entry.count;
      addTo(collections, entry.placeId, () => ({ collectionId: entry.placeId, name: entry.name, count: 0, thisPrinting: 0 }), entry.count, same);
    }
    for (const entry of deckEntries) {
      if (keyOf(entry.cardId) !== key) continue;
      addTo(
        decks,
        entry.placeId,
        () => ({ deckId: entry.placeId, name: entry.name, built: entry.built ?? false, count: 0, thisPrinting: 0 }),
        entry.count,
        entry.cardId === cardId,
      );
    }

    result[cardId] = {
      thisPrinting,
      anyPrinting,
      inCollections: [...collections.values()].sort(byCount),
      inDecks: [...decks.values()].sort(byCount),
    };
  }
  return result;
}

/** Spread into the card router: `...ownedProcedures`. */
export const ownedProcedures = {
  owned: protectedProcedure
    .meta({ description: "How many copies of each card (and its other printings) the signed-in user has, and where." })
    .input(z.object({ cardIds: z.string().min(1).array().max(OWNED_MAX_CARDS) }))
    .query(async ({ ctx, input }): Promise<Record<string, CardOwnership>> => {
      const cardIds = [...new Set(input.cardIds)];
      if (cardIds.length === 0) return {};
      const userId = ctx.session.user.id;

      const asked = await ctx.prisma.card.findMany({
        where: { id: { in: cardIds } },
        select: { id: true, oracle_id: true },
      });
      const oracleIds = [...new Set(asked.flatMap((card) => (card.oracle_id ? [card.oracle_id] : [])))];
      const printings =
        oracleIds.length === 0
          ? []
          : await ctx.prisma.card.findMany({
              where: { oracle_id: { in: oracleIds } },
              select: { id: true, oracle_id: true },
            });

      const oracleOf = new Map<string, string | null>();
      for (const card of [...asked, ...printings]) oracleOf.set(card.id, card.oracle_id);
      const lookFor = [...new Set([...cardIds, ...printings.map((card) => card.id)])];

      const [collectionRows, deckRows] = await Promise.all([
        ctx.prisma.cardsOnCollections.findMany({
          where: { cardId: { in: lookFor }, collection: { userId, deletedAt: null } },
          select: { cardId: true, count: true, collectionId: true, collection: { select: { name: true } } },
        }),
        ctx.prisma.cardsOnDecks.findMany({
          where: { cardId: { in: lookFor }, deck: { userId, deletedAt: null } },
          select: { cardId: true, count: true, deckId: true, deck: { select: { name: true, built: true } } },
        }),
      ]);

      return summarizeOwnership(
        cardIds,
        oracleOf,
        collectionRows.map((row) => ({
          cardId: row.cardId,
          count: row.count,
          placeId: row.collectionId,
          name: row.collection.name ?? "Untitled collection",
        })),
        deckRows.map((row) => ({
          cardId: row.cardId,
          count: row.count,
          placeId: row.deckId,
          name: row.deck.name,
          built: row.deck.built,
        })),
      );
    }),
};
