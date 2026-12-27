import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";
import { assertBoardAllowed, verifyDeckOwnership } from "~/server/api/util";
import { changeDeck } from "~/server/copies/deckMoves";
import { DECK_BOARDS } from "~/utils/deck/checkDeck";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { cardFinishes, defaultFinish, isFinish } from "~/utils/price";

const deckBoard = z.enum(DECK_BOARDS);

export const MAX_DECK_DESCRIPTION_LENGTH = 1000;

/**
 * The single deck page's own procedures: moving copies between boards and
 * the deck's notes. Spread into
 * deckRouter in deck.ts.
 */
export const deckPageProcedures = {
  // Moves copies of a card from one board to another, all of them unless a
  // count is given. Copies already on the target board are added to.
  moveCard: protectedProcedure
    .input(
      z.object({
        deckId: z.string(),
        cardId: z.string().min(1),
        from: deckBoard,
        to: deckBoard,
        count: z.number().int().min(1).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      if (input.from !== input.to) assertBoardAllowed(deck.format, input.to);

      const key = (board: string) => ({
        deckId_cardId_board: { deckId: deck.id, cardId: input.cardId, board },
      });

      const move = async (tx: Prisma.TransactionClient) => {
        const source = await tx.cardsOnDecks.findUnique({ where: key(input.from) });

        if (!source) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "That card isn't on that board",
          });
        }

        if (input.from === input.to) {
          return source;
        }

        const moving = Math.min(input.count ?? source.count, source.count);
        // Proxies go with the card when all of it moves; a split leaves them
        // where they were (read as at most the copies left).
        const movingProxies = moving >= source.count ? source.proxies : 0;

        if (moving >= source.count) {
          await tx.cardsOnDecks.delete({ where: key(input.from) });
        } else {
          await tx.cardsOnDecks.update({
            where: key(input.from),
            data: { count: { decrement: moving } },
          });
        }

        return tx.cardsOnDecks.upsert({
          where: key(input.to),
          create: {
            deckId: deck.id,
            cardId: input.cardId,
            board: input.to,
            count: moving,
            // The foil mark goes with the card.
            finish: source.finish,
            proxies: movingProxies,
          },
          update: {
            count: { increment: moving },
            proxies: { increment: movingProxies },
          },
        });
      };
      if (!isFeatureEnabled("copyTracking")) return ctx.prisma.$transaction(move);

      // Your copies go to the new board with the card (issue 206, step 3).
      const { result } = await changeDeck(ctx.prisma, ctx.session.user.id, deck, async (tx) => ({ result: await move(tx) }));
      return result;
    }),

  // Swaps a deck entry to another printing of the same card, like the one
  // you own (Mat, PR 172). Count, proxies and place in the list go with it;
  // the foil mark too, when the new printing comes in that finish. Copies
  // already there in that printing are added to.
  switchPrinting: protectedProcedure
    .input(
      z.object({
        deckId: z.string(),
        board: deckBoard.default("main"),
        fromCardId: z.string().min(1),
        toCardId: z.string().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);
      const key = (cardId: string) => ({
        deckId_cardId_board: { deckId: deck.id, cardId, board: input.board },
      });

      const cards = await ctx.prisma.card.findMany({
        where: { id: { in: [input.fromCardId, input.toCardId] } },
        select: { id: true, oracle_id: true, finishes: true },
      });
      const from = cards.find((card) => card.id === input.fromCardId);
      const to = cards.find((card) => card.id === input.toCardId);
      if (!from || !to) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Card not found" });
      }
      if (!from.oracle_id || from.oracle_id !== to.oracle_id) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That's a different card, not another printing" });
      }

      return ctx.prisma.$transaction(async (tx) => {
        const source = await tx.cardsOnDecks.findUnique({ where: key(input.fromCardId) });
        if (!source) {
          throw new TRPCError({ code: "NOT_FOUND", message: "That card isn't on that board" });
        }
        if (input.fromCardId === input.toCardId) return source;

        const printed = cardFinishes(to.finishes);
        const keepsFinish = printed.length === 0 || (isFinish(source.finish) && printed.includes(source.finish));
        const finish = keepsFinish ? source.finish : defaultFinish(to.finishes);

        await tx.cardsOnDecks.delete({ where: key(input.fromCardId) });
        return tx.cardsOnDecks.upsert({
          where: key(input.toCardId),
          create: {
            deckId: deck.id,
            cardId: input.toCardId,
            board: input.board,
            count: source.count,
            proxies: source.proxies,
            finish,
            createdAt: source.createdAt,
          },
          update: {
            count: { increment: source.count },
            proxies: { increment: source.proxies },
          },
        });
      });
    }),

  // The deck's notes. A blank one is stored as no notes.
  setDescription: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        description: z
          .string()
          .trim()
          .max(MAX_DECK_DESCRIPTION_LENGTH, `Notes can be at most ${MAX_DECK_DESCRIPTION_LENGTH} characters`),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.id);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { description: input.description === "" ? null : input.description },
      });
    }),
};
