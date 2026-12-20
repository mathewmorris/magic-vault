import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";

/** One place holding copies of one printing. */
export type PrintingPlace = {
  kind: "collection" | "deck";
  id: string;
  name: string;
  count: number;
  /** Decks only: put together with real cards. */
  built?: boolean;
};

/** Your copies of one printing of a card, and where each one is. */
export type PrintingCopies = {
  cardId: string;
  setName: string | null;
  setCode: string | null;
  collectorNumber: string | null;
  /** Copies of this printing across your collections. */
  owned: number;
  /** Copies of this printing across your decks, any board. */
  inDecks: number;
  /** Collections first, then decks, most copies first. */
  places: PrintingPlace[];
};

type Entry = { cardId: string; count: number; placeId: string; name: string; built?: boolean };
type PrintingInfo = { id: string; set: string | null; set_name: string | null; collector_number: string | null };

/**
 * Groups collection and deck entries by printing (Reid, issue 181: "every
 * specific copy should display where it is"). The printing being looked at
 * comes first, then the rest by copies owned.
 */
export function summarizeByPrinting(
  currentCardId: string,
  printings: readonly PrintingInfo[],
  collectionEntries: readonly Entry[],
  deckEntries: readonly Entry[],
): PrintingCopies[] {
  const info = new Map(printings.map((card) => [card.id, card]));
  const byCard = new Map<string, PrintingCopies>();
  const get = (cardId: string) => {
    let row = byCard.get(cardId);
    if (!row) {
      const card = info.get(cardId);
      row = {
        cardId,
        setName: card?.set_name ?? null,
        setCode: card?.set ?? null,
        collectorNumber: card?.collector_number ?? null,
        owned: 0,
        inDecks: 0,
        places: [],
      };
      byCard.set(cardId, row);
    }
    return row;
  };
  const addPlace = (row: PrintingCopies, place: PrintingPlace) => {
    const same = row.places.find((p) => p.kind === place.kind && p.id === place.id);
    if (same) same.count += place.count;
    else row.places.push(place);
  };

  for (const entry of collectionEntries) {
    if (entry.count <= 0) continue;
    const row = get(entry.cardId);
    row.owned += entry.count;
    addPlace(row, { kind: "collection", id: entry.placeId, name: entry.name, count: entry.count });
  }
  for (const entry of deckEntries) {
    if (entry.count <= 0) continue;
    const row = get(entry.cardId);
    row.inDecks += entry.count;
    addPlace(row, { kind: "deck", id: entry.placeId, name: entry.name, count: entry.count, built: entry.built ?? false });
  }

  const kindOrder = (place: PrintingPlace) => (place.kind === "collection" ? 0 : 1);
  for (const row of byCard.values()) {
    row.places.sort((a, b) => kindOrder(a) - kindOrder(b) || b.count - a.count || a.name.localeCompare(b.name));
  }
  return [...byCard.values()].sort(
    (a, b) =>
      Number(b.cardId === currentCardId) - Number(a.cardId === currentCardId) ||
      b.owned - a.owned ||
      b.inDecks - a.inDecks ||
      (a.setName ?? "").localeCompare(b.setName ?? "") ||
      a.cardId.localeCompare(b.cardId),
  );
}

/** Spread into the card router: `...copiesByPrintingProcedures`. */
export const copiesByPrintingProcedures = {
  copiesByPrinting: protectedProcedure
    .meta({ description: "The signed-in user's copies of each printing of a card, and where each printing is." })
    .input(z.object({ cardId: z.string().min(1) }))
    .query(async ({ ctx, input }): Promise<PrintingCopies[]> => {
      const userId = ctx.session.user.id;
      const asked = await ctx.prisma.card.findUnique({
        where: { id: input.cardId },
        select: { id: true, oracle_id: true },
      });
      if (!asked) return [];

      const printings = asked.oracle_id
        ? await ctx.prisma.card.findMany({
            where: { oracle_id: asked.oracle_id },
            select: { id: true },
          })
        : [{ id: asked.id }];
      const lookFor = [...new Set([asked.id, ...printings.map((card) => card.id)])];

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

      const held = [...new Set([...collectionRows, ...deckRows].map((row) => row.cardId))];
      const info =
        held.length === 0
          ? []
          : await ctx.prisma.card.findMany({
              where: { id: { in: held } },
              select: { id: true, set: true, set_name: true, collector_number: true },
            });

      return summarizeByPrinting(
        asked.id,
        info,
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
