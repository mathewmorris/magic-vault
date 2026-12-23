import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { proposeForUser, syncCopies } from "~/server/copies/sync";
import { isFeatureEnabled } from "~/utils/featureFlags";

/** Every copies procedure is off unless the copyTracking flag is on here. */
function assertCopyTracking() {
  if (!isFeatureEnabled("copyTracking")) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Copy tracking isn't on here." });
  }
}

/**
 * Real copies (issue 206, step 1). No screens use these yet: they keep your
 * copies in step with your collection counts and show where your copies
 * would go in your decks, without moving anything.
 */
export const copiesRouter = createTRPCRouter({
  // Brings your copies in step with your collection counts.
  sync: protectedProcedure.mutation(async ({ ctx }) => {
    assertCopyTracking();
    return syncCopies(ctx.prisma, ctx.session.user.id);
  }),

  // How many copies you have, how many sit in a deck, and whether they match your counts.
  summary: protectedProcedure.query(async ({ ctx }) => {
    assertCopyTracking();
    const userId = ctx.session.user.id;
    const live = { userId, leftAt: null, collection: { deletedAt: null } };
    const [copies, placed, counted] = await Promise.all([
      ctx.prisma.cardCopy.count({ where: live }),
      ctx.prisma.cardCopy.count({ where: { ...live, deckId: { not: null } } }),
      ctx.prisma.cardsOnCollections.aggregate({
        where: { collection: { userId, deletedAt: null } },
        _sum: { count: true },
      }),
    ]);
    const counts = counted._sum.count ?? 0;
    return { copies, placed, free: copies - placed, counts, inStep: copies === counts };
  }),

  // Where your free copies would go in your decks, Built decks first. Nothing moves.
  proposal: protectedProcedure.query(async ({ ctx }) => {
    assertCopyTracking();
    return proposeForUser(ctx.prisma, ctx.session.user.id);
  }),

  // One copy's history, oldest first.
  history: protectedProcedure.input(z.object({ copyId: z.string().min(1) })).query(async ({ ctx, input }) => {
    assertCopyTracking();
    const copy = await ctx.prisma.cardCopy.findFirst({
      where: { id: input.copyId, userId: ctx.session.user.id },
      select: { id: true, cardId: true, finish: true, collectionId: true, deckId: true, board: true, leftAt: true },
    });
    if (!copy) throw new TRPCError({ code: "NOT_FOUND", message: "Copy not found" });
    const events = await ctx.prisma.copyEvent.findMany({
      where: { copyId: copy.id },
      orderBy: { createdAt: "asc" },
      select: { kind: true, deckId: true, deckName: true, board: true, createdAt: true },
    });
    return { copy, events };
  }),
});
