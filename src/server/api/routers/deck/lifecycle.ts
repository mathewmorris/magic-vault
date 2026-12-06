import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";
import { assertBoardAllowed, verifyDeckOwnership } from "~/server/api/util";
import { DECK_BOARDS } from "~/utils/deck/checkDeck";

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

      return ctx.prisma.$transaction(async (tx) => {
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
