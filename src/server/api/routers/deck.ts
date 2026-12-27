import { type CardsOnDecks, type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { assertBoardAllowed, assertCommanderAllowed, isDeckShared, verifyDeckOwnership, verifyDeckReadAccess } from "~/server/api/util";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { deckImportExportProcedures } from "./deck/importExport";
import { DECK_BOARDS, DECK_FORMATS, parseBoard } from "~/utils/deck/checkDeck";
import { cardFinishes, FINISHES, isFinish } from "~/utils/price";
import { computeOwnership, entryProxies } from "~/utils/deck/ownership";
import { deckPageProcedures } from "./deck/lifecycle";
import { deckListProcedures } from "./deck/summaries";

const deckName = z
  .string()
  .trim()
  .min(1, "Deck name can't be empty")
  .max(50, "Deck name can be at most 50 characters");

const deckFormat = z.enum(DECK_FORMATS);
const deckBoard = z.enum(DECK_BOARDS);

/**
 * The Card columns the deck page reads (deckCardView, deck stats, checkDeck,
 * ownership, the add-to-collection panel). A full Card row is ~3.8 KB, mostly
 * purchase_uris, all_parts and other columns the page never shows, and this
 * query runs on every deck page load, so it asks for only these.
 */
export const deckCardSelect = {
  id: true,
  name: true,
  oracle_id: true,
  set: true,
  set_name: true,
  collector_number: true,
  rarity: true,
  image_uris: true,
  card_faces: true,
  mana_cost: true,
  cmc: true,
  type_line: true,
  oracle_text: true,
  artist: true,
  color_identity: true,
  finishes: true,
  legalities: true,
  // Prices live in CardPrice; the deck page and stats show values.
  price: { select: { prices: true } },
} satisfies Prisma.CardSelect;

type CardWithPrice = Prisma.CardGetPayload<{ select: typeof deckCardSelect }>;

// Stops a typo like 4000 from making a deck nobody can scroll through.
const MAX_COPIES = 250;

export const deckRouter = createTRPCRouter({
  ...deckPageProcedures,
  ...deckListProcedures,
  ...deckImportExportProcedures,

  // The user's decks, most recently changed first, each with how many cards
  // are in the deck itself (main plus commander, not the sideboard).
  getAll: protectedProcedure.query(async ({ ctx }) => {
    const decks = await ctx.prisma.deck.findMany({
      where: {
        userId: ctx.session.user.id,
        deletedAt: null,
      },
      orderBy: { updatedAt: "desc" },
    });

    const entries: CardsOnDecks[] = decks.length === 0
      ? []
      : await ctx.prisma.cardsOnDecks.findMany({
          where: {
            deckId: { in: decks.map((deck) => deck.id) },
          },
        });

    const cardCounts = new Map<string, number>();
    for (const entry of entries) {
      if (entry.board === "side") continue;
      cardCounts.set(entry.deckId, (cardCounts.get(entry.deckId) ?? 0) + entry.count);
    }

    return decks.map((deck) => ({ ...deck, cardCount: cardCounts.get(deck.id) ?? 0 }));
  }),

  // A deck with its cards, oldest first. Entries whose card no longer exists
  // are skipped, same as collections. The owner sees their deck; anyone else
  // signed in sees it only while it's shared (issue 176), read only.
  getById: protectedProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ ctx, input }) => {
      const deck = await ctx.prisma.deck.findUnique({
        where: { id: input.id },
      });

      const isOwner = deck?.userId === ctx.session.user.id;

      // Someone else's unshared deck looks exactly like a missing one, so ids
      // can't be probed to find out which decks exist.
      if (!deck || (!isOwner && !isDeckShared(deck))) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Deck not found",
        });
      }

      // A visitor sees whose deck it is.
      const owner = isOwner
        ? null
        : await ctx.prisma.user.findUnique({ where: { id: deck.userId }, select: { name: true } });

      const entries = await ctx.prisma.cardsOnDecks.findMany({
        where: { deckId: deck.id },
        orderBy: [
          { createdAt: "asc" },
          { cardId: "asc" },
        ],
      });

      const cards: CardWithPrice[] = entries.length === 0
        ? []
        : await ctx.prisma.card.findMany({
            where: {
              id: { in: Array.from(new Set(entries.map((entry) => entry.cardId))) },
            },
            select: deckCardSelect,
          });
      const cardsById = new Map(cards.map((card) => [card.id, card]));

      return {
        ...deck,
        isOwner,
        ownerName: owner?.name ?? null,
        cards: entries.flatMap((entry) => {
          const card = cardsById.get(entry.cardId);
          return card
            ? [
                {
                  card,
                  count: entry.count,
                  board: parseBoard(entry.board),
                  finish: isFinish(entry.finish) ? entry.finish : ("nonfoil" as const),
                  proxies: entryProxies(entry),
                },
              ]
            : [];
        }),
      };
    }),

  create: protectedProcedure
    .input(
      z.object({
        name: deckName,
        format: deckFormat.default("commander"),
        description: z.string().trim().max(1000).optional(),
      })
    )
    .mutation(({ ctx, input }) => {
      return ctx.prisma.deck.create({
        data: {
          name: input.name,
          format: input.format,
          // A blank description is stored as no description.
          description: input.description === "" ? null : input.description ?? null,
          user: {
            connect: {
              id: ctx.session.user.id,
            },
          },
        },
      });
    }),

  rename: protectedProcedure
    .input(z.object({ id: z.string(), name: deckName }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.id);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { name: input.name },
      });
    }),

  setFormat: protectedProcedure
    .input(z.object({ id: z.string(), format: deckFormat }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.id);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { format: input.format },
      });
    }),

  softDelete: protectedProcedure
    .input(z.object({ deckId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { deletedAt: new Date() },
      });
    }),

  addCard: protectedProcedure
    .input(z.object({ deckId: z.string(), cardId: z.string().min(1), board: deckBoard.default("main") }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      assertBoardAllowed(deck.format, input.board);

      const card = await ctx.prisma.card.findUnique({
        where: { id: input.cardId },
      });

      if (!card) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Card not found",
        });
      }

      await assertCommanderAllowed(ctx.prisma, deck, input.board, [{ cardId: card.id, count: 1 }]);

      return ctx.prisma.cardsOnDecks.upsert({
        where: {
          deckId_cardId_board: {
            deckId: deck.id,
            cardId: card.id,
            board: input.board,
          },
        },
        create: {
          deckId: deck.id,
          cardId: card.id,
          board: input.board,
          count: 1,
        },
        update: {
          count: { increment: 1 },
        },
      });
    }),

  // Takes one copy off the board. The last copy removes the card from it.
  removeCard: protectedProcedure
    .input(z.object({ deckId: z.string(), cardId: z.string(), board: deckBoard.default("main") }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      const where = { deckId: deck.id, cardId: input.cardId, board: input.board };

      // Only decrements while there's more than one copy, so two quick
      // clicks can never leave a row sitting at 0.
      const decremented = await ctx.prisma.cardsOnDecks.updateMany({
        where: { ...where, count: { gt: 1 } },
        data: { count: { decrement: 1 } },
      });

      if (decremented.count > 0) {
        return { removed: false };
      }

      await ctx.prisma.cardsOnDecks.deleteMany({ where });

      return { removed: true };
    }),

  // Sets how many copies are on a board. 0 takes the card off it.
  setCount: protectedProcedure
    .input(
      z.object({
        deckId: z.string(),
        cardId: z.string().min(1),
        board: deckBoard.default("main"),
        count: z.number().int().min(0).max(MAX_COPIES),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      const key = { deckId: deck.id, cardId: input.cardId, board: input.board };

      if (input.count === 0) {
        await ctx.prisma.cardsOnDecks.deleteMany({ where: key });
        return { removed: true };
      }

      // A sideboard the format doesn't have, or a full commander zone, can
      // only shrink: cards there from before can be taken off, never added to.
      if (input.board !== "main") {
        const existing = await ctx.prisma.cardsOnDecks.findUnique({ where: { deckId_cardId_board: key } });
        const more = input.count - (existing?.count ?? 0);
        if (more > 0) {
          assertBoardAllowed(deck.format, input.board);
          await assertCommanderAllowed(ctx.prisma, deck, input.board, [{ cardId: input.cardId, count: more }]);
        }
      }

      const card = await ctx.prisma.card.findUnique({
        where: { id: input.cardId },
      });

      if (!card) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Card not found",
        });
      }

      await ctx.prisma.cardsOnDecks.upsert({
        where: { deckId_cardId_board: key },
        create: { ...key, count: input.count },
        update: { count: input.count },
      });

      return { removed: false };
    }),

  // Marks a deck entry foil or etched (or back to nonfoil). Only finishes the
  // card is printed in, unless the card has no finishes list stored yet.
  setFinish: protectedProcedure
    .input(
      z.object({
        deckId: z.string(),
        cardId: z.string().min(1),
        board: deckBoard.default("main"),
        finish: z.enum(FINISHES),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      const key = { deckId: deck.id, cardId: input.cardId, board: input.board };

      const entry = await ctx.prisma.cardsOnDecks.findUnique({
        where: { deckId_cardId_board: key },
      });
      if (!entry) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That card isn't on that board" });
      }

      const card = await ctx.prisma.card.findUnique({
        where: { id: input.cardId },
        select: { finishes: true },
      });
      const printed = cardFinishes(card?.finishes);
      if (input.finish !== "nonfoil" && printed.length > 0 && !printed.includes(input.finish)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `That card doesn't come ${input.finish}` });
      }

      await ctx.prisma.cardsOnDecks.update({
        where: { deckId_cardId_board: key },
        data: { finish: input.finish },
      });
      return { finish: input.finish };
    }),

  // Marks a deck built (put together with real cards) or not. A built
  // deck's copies show as taken on the user's other decks.
  setBuilt: protectedProcedure
    .input(z.object({ id: z.string(), built: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.id);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { built: input.built },
      });
    }),

  // How many of an entry's copies are proxies, from 0 up to its count.
  setProxies: protectedProcedure
    .input(
      z.object({
        deckId: z.string(),
        cardId: z.string().min(1),
        board: deckBoard.default("main"),
        proxies: z.number().int().min(0).max(MAX_COPIES),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      const key = { deckId: deck.id, cardId: input.cardId, board: input.board };

      const entry = await ctx.prisma.cardsOnDecks.findUnique({
        where: { deckId_cardId_board: key },
      });
      if (!entry) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That card isn't on that board" });
      }

      const proxies = Math.min(input.proxies, entry.count);
      await ctx.prisma.cardsOnDecks.update({
        where: { deckId_cardId_board: key },
        data: { proxies },
      });
      return { proxies };
    }),

  // Sharing on or off for a deck (issue 176). Owner only, and only while
  // the deckSharing flag is on.
  setSharing: protectedProcedure
    .input(z.object({ deckId: z.string(), shared: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      if (!isFeatureEnabled("deckSharing")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Deck sharing isn't switched on here yet" });
      }
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { shareEnabled: input.shared },
      });
    }),

  // How many copies of each deck card the user owns, in any printing, across
  // all of their collections that aren't deleted. Works on a deck shared with
  // them too, so a friend sees what they'd need to build it.
  ownership: protectedProcedure
    .input(z.object({ deckId: z.string() }))
    .query(async ({ ctx, input }) => {
      const { deck } = await verifyDeckReadAccess(ctx.prisma, ctx.session.user.id, input.deckId);

      const deckEntries = await ctx.prisma.cardsOnDecks.findMany({
        where: { deckId: deck.id },
        orderBy: [
          { createdAt: "asc" },
          { cardId: "asc" },
        ],
      });

      if (deckEntries.length === 0) {
        return computeOwnership([], [], [], []);
      }

      // computeOwnership only needs these columns (see ownership.ts).
      const deckCards = await ctx.prisma.card.findMany({
        where: {
          id: { in: Array.from(new Set(deckEntries.map((entry) => entry.cardId))) },
        },
        select: { id: true, oracle_id: true, name: true },
      });

      const collectionEntries = await ctx.prisma.cardsOnCollections.findMany({
        where: {
          collection: {
            userId: ctx.session.user.id,
            deletedAt: null,
          },
        },
      });

      if (collectionEntries.length === 0) {
        return computeOwnership(deckEntries, deckCards, [], []);
      }

      // The same cards in the user's other decks, so the page can say which
      // deck a copy is sitting in.
      const otherDeckRows = await ctx.prisma.cardsOnDecks.findMany({
        where: {
          deckId: { not: deck.id },
          deck: { userId: ctx.session.user.id, deletedAt: null },
        },
        select: {
          deckId: true,
          cardId: true,
          count: true,
          proxies: true,
          deck: { select: { name: true, built: true } },
        },
      });

      // Only the owned printings that can match a deck card: same oracle_id,
      // or the very same card when it has no oracle_id.
      const oracleIds = Array.from(
        new Set(deckCards.flatMap((card) => (card.oracle_id ? [card.oracle_id] : [])))
      );
      const idsWithoutOracle = deckCards.filter((card) => !card.oracle_id).map((card) => card.id);

      const collectionCards = await ctx.prisma.card.findMany({
        where: {
          id: {
            in: Array.from(
              new Set([
                ...collectionEntries.map((entry) => entry.cardId),
                ...otherDeckRows.map((row) => row.cardId),
              ])
            ),
          },
          OR: [
            { oracle_id: { in: oracleIds } },
            { id: { in: idsWithoutOracle } },
          ],
        },
        select: { id: true, oracle_id: true, name: true, set: true, set_name: true, collector_number: true },
      });

      return computeOwnership(
        deckEntries,
        deckCards,
        collectionEntries,
        collectionCards,
        otherDeckRows.map((row) => ({
          deckId: row.deckId,
          name: row.deck.name,
          built: row.deck.built,
          cardId: row.cardId,
          count: row.count,
          proxies: row.proxies,
        })),
      );
    }),
});
