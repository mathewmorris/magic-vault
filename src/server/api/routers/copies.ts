import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { cardInDeck, deckRowSlots } from "~/server/copies/card";
import { applyPlacements, placementReview, undoPlacements } from "~/server/copies/placements";
import { proposeForUser, syncCopies } from "~/server/copies/sync";
import { DECK_BOARDS } from "~/utils/deck/checkDeck";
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

  // One deck card, slot by slot, with your other copies and their history: the
  // drawer the pill opens (step 2). Read only.
  card: protectedProcedure
    .input(z.object({ deckId: z.string().min(1), cardId: z.string().min(1), board: z.enum(DECK_BOARDS) }))
    .query(async ({ ctx, input }) => {
      assertCopyTracking();
      const card = await cardInDeck(ctx.prisma, ctx.session.user.id, input);
      if (!card) throw new TRPCError({ code: "NOT_FOUND", message: "That card isn't in your deck" });
      return card;
    }),

  // Every row of your deck, counted the way the drawer counts it, for the
  // deck page's pills and Add buttons (Mat, Dec 31). Syncs first, so a copy
  // you just added counts straight away.
  deckRows: protectedProcedure.input(z.object({ deckId: z.string().min(1) })).query(async ({ ctx, input }) => {
    assertCopyTracking();
    await syncCopies(ctx.prisma, ctx.session.user.id);
    const rows = await deckRowSlots(ctx.prisma, ctx.session.user.id, input.deckId);
    if (!rows) throw new TRPCError({ code: "NOT_FOUND", message: "That deck isn't yours" });
    return rows;
  }),

  // Where your free copies would go in your decks, deck by deck, for you to
  // review before anything moves (step 2b).
  placements: protectedProcedure.query(async ({ ctx }) => {
    assertCopyTracking();
    return placementReview(ctx.prisma, ctx.session.user.id);
  }),

  // Puts your free copies into your decks as reviewed: all of them, or only
  // the decks you pick. Returns an action id for Undo.
  applyPlacements: protectedProcedure
    .input(z.object({ deckIds: z.array(z.string().min(1)).max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      assertCopyTracking();
      return applyPlacements(ctx.prisma, ctx.session.user.id, input.deckIds);
    }),

  // Takes back one apply: its copies that still sit where it put them come back out free.
  undoPlacements: protectedProcedure
    .input(z.object({ actionId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertCopyTracking();
      return undoPlacements(ctx.prisma, ctx.session.user.id, input.actionId);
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
      select: { kind: true, deckId: true, deckName: true, board: true, actionId: true, createdAt: true },
    });
    return { copy, events };
  }),
});
