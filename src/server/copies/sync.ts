import { randomUUID } from "node:crypto";

import { type Prisma, type PrismaClient } from "@prisma/client";

import { ownershipKey } from "~/utils/deck/ownership";
import { planOverflow, planSync, proposePlacements, type PlacementProposal } from "~/utils/copies/plan";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

/** First half of the advisory lock key, so these locks never clash with others. */
const SYNC_LOCK_SPACE = 206;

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
  return withCopyLock(db, userId, (tx) => syncInside(tx, userId));
}

/**
 * Runs `work` in one transaction holding the user's copies lock, so syncs,
 * placements and undos for one user never overlap: a second one waits here
 * until the first commits, then reads what it wrote.
 */
export async function withCopyLock<T>(db: Db, userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(${SYNC_LOCK_SPACE}::int4, hashtext(${userId}))`;
      return work(tx);
    },
    // Big collections write thousands of rows; give them room.
    { maxWait: 15_000, timeout: 60_000 },
  );
}

export async function syncInside(tx: Tx, userId: string): Promise<SyncResult> {
  const live = { collection: { userId, deletedAt: null } };
  const rows = await tx.cardsOnCollections.findMany({
    where: live,
    select: { collectionId: true, cardId: true, finish: true, condition: true, language: true, count: true },
  });
  const copies = await tx.cardCopy.findMany({
    where: { userId, leftAt: null, collection: { deletedAt: null } },
    select: { id: true, collectionId: true, cardId: true, finish: true, deckId: true, board: true, createdAt: true },
  });
  const plan = planSync(rows, copies);
  const retiring = new Set(plan.retire.map((copy) => copy.id));
  await freeOverflow(
    tx,
    userId,
    copies.flatMap((copy) =>
      copy.deckId && !retiring.has(copy.id)
        ? [{ id: copy.id, cardId: copy.cardId, deckId: copy.deckId, board: copy.board ?? "main", createdAt: copy.createdAt }]
        : [],
    ),
  );
  if (plan.create.length === 0 && plan.retire.length === 0) {
    return { created: 0, retired: 0, live: copies.length };
  }

  const now = new Date();
  const created = plan.create.map((copy) => ({ ...copy, id: randomUUID(), userId, createdAt: now, updatedAt: now }));
  const deckIds = [...new Set(plan.retire.flatMap((copy) => (copy.deckId ? [copy.deckId] : [])))];
  const decks = deckIds.length
    ? await tx.deck.findMany({ where: { id: { in: deckIds } }, select: { id: true, name: true } })
    : [];
  const deckName = new Map(decks.map((deck) => [deck.id, deck.name]));
  const boardOf = new Map(copies.map((copy) => [copy.id, copy.board]));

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
              board: boardOf.get(copy.id) ?? null,
              createdAt: now,
            },
          ]
        : []),
      // A hair later than "freed", so history reads freed, then removed.
      { copyId: copy.id, userId, kind: "removed", createdAt: new Date(now.getTime() + 1) },
    ]),
  ];

  for (const data of chunks(created)) await tx.cardCopy.createMany({ data });
  for (const ids of chunks(plan.retire.map((copy) => copy.id))) {
    await tx.cardCopy.updateMany({
      where: { id: { in: ids }, leftAt: null },
      data: { leftAt: now, deckId: null, board: null },
    });
  }
  for (const data of chunks(events)) await tx.copyEvent.createMany({ data });

  return { created: created.length, retired: plan.retire.length, live: copies.length + created.length - plan.retire.length };
}

/**
 * Takes copies back out of a deck that now asks for fewer than it holds, so
 * taking a card from 4 down to 1 in the deck sends 3 copies back to the
 * collection with a "freed" event, instead of leaving them in the deck
 * (Mat on PR 215). Deleted decks keep their copies for a recovery.
 */
async function freeOverflow(
  tx: Tx,
  userId: string,
  placed: { id: string; cardId: string; deckId: string; board: string; createdAt: Date }[],
): Promise<number> {
  if (placed.length === 0) return 0;
  const decks = await tx.deck.findMany({
    where: { userId, deletedAt: null, id: { in: [...new Set(placed.map((copy) => copy.deckId))] } },
    select: { id: true, name: true, cardEntries: { select: { cardId: true, board: true, count: true, proxies: true } } },
  });
  const live = new Map(decks.map((deck) => [deck.id, deck]));
  const inLive = placed.filter((copy) => live.has(copy.deckId));
  if (inLive.length === 0) return 0;

  const cardIds = [...new Set([...inLive.map((copy) => copy.cardId), ...decks.flatMap((deck) => deck.cardEntries.map((entry) => entry.cardId))])];
  const cards = await tx.card.findMany({ where: { id: { in: cardIds } }, select: { id: true, oracle_id: true } });
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const keyOf = (cardId: string) => {
    const card = cardById.get(cardId);
    return card ? ownershipKey(card) : `card:${cardId}`;
  };

  const out = new Set(
    planOverflow(
      inLive.map((copy) => ({ ...copy, oracleKey: keyOf(copy.cardId) })),
      decks.flatMap((deck) =>
        deck.cardEntries.map((entry) => ({
          deckId: deck.id,
          board: entry.board,
          oracleKey: keyOf(entry.cardId),
          room: entry.count - entry.proxies,
        })),
      ),
    ),
  );
  if (out.size === 0) return 0;

  const now = new Date();
  const freed = inLive.filter((copy) => out.has(copy.id));
  for (const ids of chunks(freed.map((copy) => copy.id))) {
    await tx.cardCopy.updateMany({ where: { id: { in: ids }, leftAt: null }, data: { deckId: null, board: null } });
  }
  for (const data of chunks(
    freed.map((copy) => ({
      copyId: copy.id,
      userId,
      kind: "freed",
      deckId: copy.deckId,
      deckName: live.get(copy.deckId)?.name ?? null,
      board: copy.board,
      createdAt: now,
    })),
  )) {
    await tx.copyEvent.createMany({ data });
  }
  return freed.length;
}

/**
 * Where the user's free copies would go in their decks, Built decks first
 * (issue 206). Read only: nothing is placed until the user reviews it.
 */
export async function proposeForUser(db: Db | Tx, userId: string): Promise<PlacementProposal & { cardNames: Record<string, string> }> {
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
