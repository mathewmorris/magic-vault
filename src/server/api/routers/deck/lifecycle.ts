import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";
import { verifyDeckOwnership } from "~/server/api/util";
import { DECK_BOARDS } from "~/utils/deck/checkDeck";

const deckBoard = z.enum(DECK_BOARDS);

export const MAX_DECK_DESCRIPTION_LENGTH = 1000;

/**
 * The single deck page's own procedures: recover and permanently delete,
 * moving copies between boards, and the deck's notes. Spread into
 * deckRouter in deck.ts.
 */
export const deckPageProcedures = {
  recover: protectedProcedure
    .input(z.object({ deckId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      return ctx.prisma.deck.update({
        where: { id: deck.id },
        data: { deletedAt: null },
      });
    }),

  // For good: the deck's card rows go with it (cascade). Only a deck that's
  // already deleted, so one stray call can't wipe a live deck.
  destroy: protectedProcedure
    .input(z.object({ deckId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      if (deck.deletedAt === null) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Delete the deck before removing it for good",
        });
      }

      return ctx.prisma.deck.delete({
        where: { id: deck.id },
      });
    }),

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
          },
          update: {
            count: { increment: moving },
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
