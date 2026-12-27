import { type Prisma, type PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { commanderRefusal, limitsCommanders, type CommanderCard } from "~/utils/deck/commanderPair";

export const commanderCardSelect = {
  id: true,
  name: true,
  type_line: true,
  oracle_text: true,
  card_faces: true,
} satisfies Prisma.CardSelect;

type Db = Pick<PrismaClient | Prisma.TransactionClient, "card" | "cardsOnDecks">;

/**
 * Refuses copies the commander zone has no room for: one commander, or two
 * that pair up (Commander and Brawl). Taking cards out is always fine, so call
 * this only when copies are added to or moved onto `board`, before the write.
 */
export async function assertCommanderAllowed(
  db: Db,
  deck: { id: string; format: string },
  board: string,
  adding: { cardId: string; count: number }[],
): Promise<void> {
  if (board !== "commander" || !limitsCommanders(deck.format)) return;

  const entries = await db.cardsOnDecks.findMany({
    where: { deckId: deck.id, board: "commander" },
    orderBy: [{ createdAt: "asc" }, { cardId: "asc" }],
  });
  const cards = await db.card.findMany({
    where: { id: { in: Array.from(new Set([...entries, ...adding].map((entry) => entry.cardId))) } },
    select: commanderCardSelect,
  });
  const byId = new Map<string, CommanderCard>(cards.map((card) => [card.id, card]));
  // More than three copies can't change the answer.
  const copies = (list: { cardId: string; count: number }[]) =>
    list.flatMap(({ cardId, count }) => {
      const card = byId.get(cardId);
      return card ? Array.from({ length: Math.min(count, 3) }, () => card) : [];
    });

  const zone = copies(entries);
  for (const card of copies(adding)) {
    const reason = commanderRefusal(deck.format, zone, card);
    if (reason) throw new TRPCError({ code: "BAD_REQUEST", message: `${reason}.` });
    zone.push(card);
  }
}
