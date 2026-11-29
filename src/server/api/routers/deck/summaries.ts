import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { artCrop, colorIdentity } from "~/server/collectionCardView";
import { protectedProcedure } from "~/server/api/trpc";
import { verifyDeckOwnership } from "~/server/api/util";
import { type prisma as prismaClient } from "~/server/db";
import { checkDeck, parseBoard, toDeckCheckCard, type DeckCheckCard } from "~/utils/deck/checkDeck";
import { computeOwnership } from "~/utils/deck/ownership";
import { defaultFinish, priceFor } from "~/utils/price";

/** The Card columns a deck tile needs: art, colors, price and what checkDeck reads. */
export const deckSummaryCardSelect = {
  id: true,
  name: true,
  oracle_id: true,
  image_uris: true,
  card_faces: true,
  color_identity: true,
  type_line: true,
  oracle_text: true,
  legalities: true,
  finishes: true,
  artist: true,
  price: { select: { prices: true } },
} satisfies Prisma.CardSelect;

export type DeckSummaryCard = Prisma.CardGetPayload<{ select: typeof deckSummaryCardSelect }>;

type DeckEntry = { deckId: string; cardId: string; count: number; board: string };

/** The art shown on a deck tile, with who to credit for it. */
export type DeckCover = { art: string; name: string; artist: string | null };

/** One tile on the decks list (see the summaries procedure). */
export type DeckSummary = {
  /** Main deck plus commander, not the sideboard, same as getAll. */
  cardCount: number;
  /** What one copy of each of those cards costs, in its default finish, times count. In cents. */
  totalCents: number;
  /** How many of those entries have no price. */
  unpriced: number;
  /** Union of the cards' color identity, WUBRG order. */
  colors: string[];
  cover: DeckCover | null;
  /** How many things checkDeck says keep the deck from being legal. 0 is legal. */
  problemCount: number;
  /** Copies the user owns of the cards they need (main plus commander). */
  owned: number;
  needed: number;
};

function artistOf(card: Pick<DeckSummaryCard, "artist" | "card_faces">): string | null {
  if (card.artist) return card.artist;
  const faces = card.card_faces as { artist?: unknown }[] | null;
  const artist = Array.isArray(faces) ? faces[0]?.artist : undefined;
  return typeof artist === "string" && artist !== "" ? artist : null;
}

function cardCents(card: Pick<DeckSummaryCard, "price" | "finishes">): number | null {
  return priceFor(card.price?.prices ?? null, defaultFinish(card.finishes));
}

/**
 * Everything on a deck's tile except ownership. Entries whose card no longer
 * exists are skipped, same as the deck page. The cover is the commander's
 * art when there is one, otherwise the priciest main deck card that has art.
 */
export function summarizeDeck(
  format: string,
  entries: Omit<DeckEntry, "deckId">[],
  cardsById: Map<string, DeckSummaryCard>,
): Omit<DeckSummary, "owned" | "needed"> {
  const colors = new Set<string>();
  const checkCards: DeckCheckCard[] = [];
  let cardCount = 0;
  let totalCents = 0;
  let unpriced = 0;
  let commanderCover: DeckCover | null = null;
  let mainCover: (DeckCover & { cents: number }) | null = null;

  for (const entry of entries) {
    const card = cardsById.get(entry.cardId);
    if (!card) continue;
    const board = parseBoard(entry.board);
    checkCards.push(toDeckCheckCard(card, entry.count, board));
    if (board === "side") continue;

    cardCount += entry.count;
    colorIdentity(card.color_identity).forEach((color) => colors.add(color));
    const cents = cardCents(card);
    if (cents === null) unpriced += 1;
    else totalCents += cents * entry.count;

    const art = artCrop(card);
    if (!art) continue;
    if (board === "commander") {
      commanderCover ??= { art, name: card.name, artist: artistOf(card) };
    } else if (!mainCover || (cents ?? -1) > mainCover.cents) {
      mainCover = { art, name: card.name, artist: artistOf(card), cents: cents ?? -1 };
    }
  }

  const cover = commanderCover ?? (mainCover ? { art: mainCover.art, name: mainCover.name, artist: mainCover.artist } : null);

  return {
    cardCount,
    totalCents,
    unpriced,
    colors: colorIdentity(Array.from(colors)),
    cover,
    problemCount: checkDeck(format, checkCards).length,
  };
}

type Db = typeof prismaClient;

/** The entries of these decks, oldest first, and the cards they name. Two queries. */
async function loadDeckCards(prisma: Db, deckIds: string[]) {
  const entries: DeckEntry[] = deckIds.length === 0
    ? []
    : await prisma.cardsOnDecks.findMany({
        where: { deckId: { in: deckIds } },
        select: { deckId: true, cardId: true, count: true, board: true },
        orderBy: [{ createdAt: "asc" }, { cardId: "asc" }],
      });

  const cards = entries.length === 0
    ? []
    : await prisma.card.findMany({
        where: { id: { in: Array.from(new Set(entries.map((entry) => entry.cardId))) } },
        select: deckSummaryCardSelect,
      });

  const byDeck = new Map<string, DeckEntry[]>();
  for (const entry of entries) {
    const list = byDeck.get(entry.deckId) ?? [];
    list.push(entry);
    byDeck.set(entry.deckId, list);
  }

  return { byDeck, cardsById: new Map(cards.map((card) => [card.id, card])) };
}

/**
 * The user's collection rows and cards that can count toward these deck
 * cards (same oracle_id, or the very same card when it has none), like the
 * ownership procedure. Two queries at most.
 */
type OwnedCards = {
  collectionEntries: { cardId: string; count: number }[];
  collectionCards: { id: string; oracle_id: string | null }[];
};

async function loadOwnedCards(prisma: Db, userId: string, deckCards: DeckSummaryCard[]): Promise<OwnedCards> {
  if (deckCards.length === 0) return { collectionEntries: [], collectionCards: [] };

  const collectionEntries = await prisma.cardsOnCollections.findMany({
    where: { collection: { userId, deletedAt: null } },
    select: { cardId: true, count: true },
  });
  if (collectionEntries.length === 0) return { collectionEntries, collectionCards: [] };

  const oracleIds = Array.from(new Set(deckCards.flatMap((card) => (card.oracle_id ? [card.oracle_id] : []))));
  const idsWithoutOracle = deckCards.filter((card) => !card.oracle_id).map((card) => card.id);

  const collectionCards = await prisma.card.findMany({
    where: {
      id: { in: Array.from(new Set(collectionEntries.map((entry) => entry.cardId))) },
      OR: [{ oracle_id: { in: oracleIds } }, { id: { in: idsWithoutOracle } }],
    },
    select: { id: true, oracle_id: true },
  });

  // Only rows that can match a deck card, so each deck's count stays quick.
  const matching = new Set(collectionCards.map((card) => card.id));
  return {
    collectionEntries: collectionEntries.filter((entry) => matching.has(entry.cardId)),
    collectionCards,
  };
}

const deckId = z.object({ deckId: z.string() });

export const deckListProcedures = {
  // What the decks list shows on each tile, keyed by deck id, for every deck
  // that isn't deleted (empty ones too). Five queries however many decks.
  summaries: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const decks = await ctx.prisma.deck.findMany({
      where: { userId, deletedAt: null },
      select: { id: true, format: true },
    });

    const { byDeck, cardsById } = await loadDeckCards(ctx.prisma, decks.map((deck) => deck.id));
    const deckCards = Array.from(cardsById.values());
    const { collectionEntries, collectionCards } = await loadOwnedCards(ctx.prisma, userId, deckCards);

    const summaries: Record<string, DeckSummary> = {};
    for (const deck of decks) {
      const entries = byDeck.get(deck.id) ?? [];
      const played = entries.filter((entry) => entry.board !== "side");
      const { totals } = computeOwnership(played, deckCards, collectionEntries, collectionCards);
      summaries[deck.id] = {
        ...summarizeDeck(deck.format, entries, cardsById),
        owned: totals.owned,
        needed: totals.needed,
      };
    }

    return summaries;
  }),

  // The user's deleted decks, most recently deleted first, with what a tile
  // needs to recognize them.
  deleted: protectedProcedure.query(async ({ ctx }) => {
    const decks = await ctx.prisma.deck.findMany({
      where: { userId: ctx.session.user.id, deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
    });

    const { byDeck, cardsById } = await loadDeckCards(ctx.prisma, decks.map((deck) => deck.id));

    return decks.map((deck) => {
      const { cardCount, colors, cover } = summarizeDeck(deck.format, byDeck.get(deck.id) ?? [], cardsById);
      return { ...deck, cardCount, colors, cover };
    });
  }),

  recover: protectedProcedure.input(deckId).mutation(async ({ ctx, input }) => {
    const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

    return ctx.prisma.deck.update({
      where: { id: deck.id },
      data: { deletedAt: null },
    });
  }),

  // Gone for good, cards and all. Only a deleted deck can be destroyed, so a
  // live deck is never one stray call away from vanishing.
  destroy: protectedProcedure.input(deckId).mutation(async ({ ctx, input }) => {
    const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

    if (!deck.deletedAt) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Delete the deck before removing it for good",
      });
    }

    return ctx.prisma.deck.delete({ where: { id: deck.id } });
  }),
};
