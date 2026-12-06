import { TRPCError } from "@trpc/server";

import { sideboardRefusal } from "~/utils/deck/checkDeck";

/**
 * Refuses putting cards on the sideboard of a deck whose format has none
 * (Commander, Brawl, Oathbreaker). Taking cards off it is always fine, so
 * call this only when copies would be added to or moved onto `board`.
 */
export function assertBoardAllowed(format: string, board: string): void {
  if (board !== "side") return;
  const reason = sideboardRefusal(format);
  if (reason) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `${reason}, so cards can't go there.` });
  }
}
