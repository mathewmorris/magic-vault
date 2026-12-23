import { randomUUID } from "node:crypto";

import { type PrismaClient } from "@prisma/client";

import { ownershipKey } from "~/utils/deck/ownership";
import { planSync, proposePlacements, type PlacementProposal } from "~/utils/copies/plan";

type Db = PrismaClient;

/** Rows written per statement, so a big collection doesn't make one huge query. */
const CHUNK = 500;

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type SyncResult = { created: number; retired: number; live: number };

/**
 * Keeps a user's copies in step with their collection counts (issue 206,
 * step 1): one CardCopy for each copy CardsOnCollections says they have, in
 * collections that aren't deleted. New copies get an "added" event. When a
 * count goes down, the extra copies get leftAt (never deleted, so their
 * history stays), free ones first, and a copy leaving a deck gets a "freed"
 * event before its "removed". Copies in deleted collections are left alone,
 * so recovering a collection brings its copies back as they were.
 */
export async function syncCopies(db: Db, userId: string): Promise<SyncResult> {
  const live = { collection: { userId, deletedAt: null } };
  const [rows, copies] = await Promise.all([
    db.cardsOnCollections.findMany({
      where: live,
      select: { collectionId: true, cardId: true, finish: true, condition: true, language: true, count: true },
    }),
    db.cardCopy.findMany({
      where: { userId, leftAt: null, collection: { deletedAt: null } },
      select: { id: true, collectionId: true, cardId: true, finish: true, deckId: true, createdAt: true },
    }),
  ]);
  const plan = planSync(rows, copies);
  if (plan.create.length === 0 && plan.retire.length === 0) {
    return { created: 0, retired: 0, live: copies.length };
  }

  const now = new Date();
  const created = plan.create.map((copy) => ({ ...copy, id: randomUUID(), userId, createdAt: now, updatedAt: now }));
  const deckIds = [...new Set(plan.retire.flatMap((copy) => (copy.deckId ? [copy.deckId] : [])))];
  const decks = deckIds.length
    ? await db.deck.findMany({ where: { id: { in: deckIds } }, select: { id: true, name: true } })
    : [];
  const deckName = new Map(decks.map((deck) => [deck.id, deck.name]));
  const retiredBoards = new Map(
    (
      await db.cardCopy.findMany({
        where: { id: { in: plan.retire.filter((copy) => copy.deckId).map((copy) => copy.id) } },
        select: { id: true, board: true },
      })
    ).map((copy) => [copy.id, copy.board]),
  );

  const events = [
    ...created.map((copy) => ({ copyId: copy.id, userId, kind: "added", createdAt: now })),
    ...plan.retire.flatMap((copy) => [
      ...(copy.deckId
        ? [
            {
              copyId: copy.id,
              userId,
              kind: "freed",
              deckId: copy.deckId,
              deckName: deckName.get(copy.deckId) ?? null,
              board: retiredBoards.get(copy.id) ?? null,
              createdAt: now,
            },
          ]
        : []),
      // A hair later than "freed", so history reads freed, then removed.
      { copyId: copy.id, userId, kind: "removed", createdAt: new Date(now.getTime() + 1) },
    ]),
  ];

  await db.$transaction([
    ...chunks(created).map((data) => db.cardCopy.createMany({ data })),
    ...chunks(plan.retire.map((copy) => copy.id)).map((ids) =>
      db.cardCopy.updateMany({
        where: { id: { in: ids }, leftAt: null },
        data: { leftAt: now, deckId: null, board: null },
      }),
    ),
    ...chunks(events).map((data) => db.copyEvent.createMany({ data })),
  ]);

  return { created: created.length, retired: plan.retire.length, live: copies.length + created.length - plan.retire.length };
}

/**
 * Where the user's free copies would go in their decks, Built decks first
 * (issue 206). Read only: nothing is placed until the user reviews it.
 */
export async function proposeForUser(db: Db, userId: string): Promise<PlacementProposal & { cardNames: Record<string, string> }> {
  const [decks, copies] = await Promise.all([
    db.deck.findMany({
      where: { userId, deletedAt: null },
      select: {
        id: true,
        name: true,
        built: true,
        updatedAt: true,
        cardEntries: { select: { cardId: true, board: true, count: true, proxies: true, finish: true, exactPrinting: true } },
      },
    }),
    db.cardCopy.findMany({
      where: { userId, leftAt: null, collection: { deletedAt: null } },
      select: { id: true, cardId: true, finish: true, deckId: true, board: true },
    }),
  ]);

  const cardIds = [...new Set([...decks.flatMap((deck) => deck.cardEntries.map((entry) => entry.cardId)), ...copies.map((copy) => copy.cardId)])];
  const cards = cardIds.length
    ? await db.card.findMany({ where: { id: { in: cardIds } }, select: { id: true, oracle_id: true, name: true } })
    : [];
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const keyOf = (cardId: string) => {
    const card = cardById.get(cardId);
    return card ? ownershipKey(card) : `card:${cardId}`;
  };

  // Copies already in a deck count toward that deck's rows, by card and board.
  const held = new Map<string, number>();
  for (const copy of copies) {
    if (!copy.deckId) continue;
    const key = `${copy.deckId}\u0000${copy.board ?? "main"}\u0000${keyOf(copy.cardId)}`;
    held.set(key, (held.get(key) ?? 0) + 1);
  }
  const takeHeld = (deckId: string, board: string, oracleKey: string, want: number) => {
    const key = `${deckId}\u0000${board}\u0000${oracleKey}`;
    const have = held.get(key) ?? 0;
    const used = Math.min(have, want);
    held.set(key, have - used);
    return used;
  };

  const proposal = proposePlacements(
    decks.map((deck) => ({
      deckId: deck.id,
      name: deck.name,
      built: deck.built,
      updatedAt: deck.updatedAt,
      entries: deck.cardEntries.map((entry) => {
        const oracleKey = keyOf(entry.cardId);
        return {
          ...entry,
          oracleKey,
          held: takeHeld(deck.id, entry.board, oracleKey, Math.max(0, entry.count - entry.proxies)),
        };
      }),
    })),
    copies
      .filter((copy) => copy.deckId === null)
      .map((copy) => ({ id: copy.id, cardId: copy.cardId, finish: copy.finish, oracleKey: keyOf(copy.cardId) })),
  );

  const named = new Set(proposal.placements.flatMap((placement) => [placement.cardId, placement.copyCardId]));
  const cardNames = Object.fromEntries([...named].map((id) => [id, cardById.get(id)?.name ?? id]));
  return { ...proposal, cardNames };
}
