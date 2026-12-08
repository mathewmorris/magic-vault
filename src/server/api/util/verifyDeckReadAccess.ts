import { type Deck } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { type prisma as prismaClient } from "~/server/db";
import { isFeatureEnabled } from "~/utils/featureFlags";

/**
 * Whether anyone signed in with the link may look at this deck (issue 176):
 * the owner turned sharing on, the deck isn't deleted, and the deckSharing
 * flag is on here.
 */
export function isDeckShared(deck: Pick<Deck, "shareEnabled" | "deletedAt">): boolean {
  return deck.shareEnabled && deck.deletedAt == null && isFeatureEnabled("deckSharing");
}

/**
 * Like verifyDeckOwnership, but for read-only procedures: the owner gets in,
 * and so does anyone signed in when the deck is shared. Everyone else gets
 * the same errors verifyDeckOwnership gives.
 */
export const verifyDeckReadAccess = async (
  prisma: typeof prismaClient,
  userId: string,
  deckId: string
): Promise<{ deck: Deck; isOwner: boolean }> => {
  const deck = await prisma.deck.findUnique({
    where: { id: deckId },
  });

  if (!deck) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Deck not found",
    });
  }

  if (deck.userId === userId) return { deck, isOwner: true };
  if (isDeckShared(deck)) return { deck, isOwner: false };

  throw new TRPCError({
    code: "FORBIDDEN",
    message: "You are not authorized to access this deck",
  });
};
