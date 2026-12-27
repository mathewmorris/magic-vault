import { randomUUID } from "node:crypto";

import { type Prisma, type PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { syncInside, withCopyLock } from "~/server/copies/sync";
import { proposePlacements, type FreeCopy, type PlacementDeck } from "~/utils/copies/plan";
import { copyLabel } from "~/utils/copies/slots";
import { ownershipKey } from "~/utils/deck/ownership";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
type DeckRef = { id: string; name: string };
type RowRef = { cardId: string; board: string };
/** Where a copy sits: a deck and board, or null when it's free. */
type Place = { deckId: string; board: string } | null;

/** What happened to your copies in one tap, for the message and its Undo. */
export type CopyMove = {
  /** Groups this tap's events, for Undo. Null when no copy moved. */
  actionId: string | null;
  /** "DOM 168 nonfoil" for each copy that went in. */
  used: string[];
  /** The same for each copy that came back out to your collection. */
  freed: string[];
  /** Decks holding your copies of the card, when none was free to use. */
  elsewhere: string[];
};

/** A deck row as it was before its last copy came off, so Undo can put it back the same. */
export type RowDetails = { finish: string; proxies: number; exactPrinting: boolean };

type DeckState = {
  entries: (PlacementDeck["entries"][number] & { held: number })[];
  /** Copies sitting in the deck beyond what its rows ask for, with their board. */
  spare: (FreeCopy & { board: string })[];
};

async function oracleKeys(tx: Tx, cardIds: string[]) {
  const ids = [...new Set(cardIds)];
  const cards = ids.length
    ? await tx.card.findMany({ where: { id: { in: ids } }, select: { id: true, oracle_id: true, name: true } })
    : [];
  const byId = new Map(cards.map((card) => [card.id, card]));
  return (cardId: string) => {
    const card = byId.get(cardId);
    return card ? ownershipKey(card) : `card:${cardId}`;
  };
}

/** One deck's rows, matched up with the copies sitting in it, board by board. */
async function readDeck(tx: Tx, userId: string, deckId: string): Promise<DeckState> {
  const [rows, copies] = await Promise.all([
    tx.cardsOnDecks.findMany({
      where: { deckId },
      select: { cardId: true, board: true, count: true, proxies: true, finish: true, exactPrinting: true },
    }),
    tx.cardCopy.findMany({
      where: { userId, deckId, leftAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, cardId: true, finish: true, board: true },
    }),
  ]);
  const keyOf = await oracleKeys(tx, [...rows, ...copies].map((row) => row.cardId));
  const entries = rows.map((row) => ({ ...row, oracleKey: keyOf(row.cardId), held: 0 }));
  const sitting = copies.map((copy) => ({ ...copy, board: copy.board ?? "main", oracleKey: keyOf(copy.cardId) }));

  // The same matching the review uses, with only this deck's own copies: a
  // copy that finds a slot stays, the rest are spare.
  const keptIds = new Set<string>();
  for (const board of new Set(sitting.map((copy) => copy.board))) {
    const { placements } = proposePlacements(
      [{ deckId, name: "", built: false, updatedAt: new Date(0), entries: entries.filter((entry) => entry.board === board) }],
      sitting.filter((copy) => copy.board === board),
    );
    for (const placement of placements) {
      keptIds.add(placement.copyId);
      const entry = entries.find((row) => row.board === board && row.cardId === placement.cardId);
      if (entry) entry.held += 1;
    }
  }
  return {
    entries,
    spare: sitting.filter((copy) => !keptIds.has(copy.id)),
  };
}

const placeIn = (deck: DeckRef, entries: DeckState["entries"], copies: FreeCopy[]) =>
  proposePlacements([{ deckId: deck.id, name: deck.name, built: false, updatedAt: new Date(0), entries }], copies).placements;

const openSlots = (entry: DeckState["entries"][number]) =>
  Math.max(0, entry.count - Math.min(Math.max(0, entry.proxies), entry.count) - entry.held);

type EventInput = { copyId: string; deck: { id: string; name: string | null }; board: string | null };

/** Writes one kind of event for each copy. "placed" lands a hair after "freed", so history reads in order. */
async function record(tx: Tx, userId: string, actionId: string, kind: "placed" | "freed", moves: EventInput[]) {
  if (moves.length === 0) return;
  const createdAt = new Date(Date.now() + (kind === "placed" ? 1 : 0));
  await tx.copyEvent.createMany({
    data: moves.map(({ copyId, deck, board }) => ({
      copyId,
      userId,
      kind,
      deckId: deck.id,
      deckName: deck.name,
      board,
      actionId,
      createdAt,
    })),
  });
}

async function put(tx: Tx, userId: string, copyIds: string[], where: Place) {
  if (copyIds.length === 0) return;
  await tx.cardCopy.updateMany({
    where: { id: { in: copyIds }, userId, leftAt: null },
    data: { deckId: where?.deckId ?? null, board: where?.board ?? null },
  });
}

/** Puts each copy on its board, one write per board, so a big import stays quick. */
async function putOnBoards(tx: Tx, userId: string, deckId: string, placements: { copyId: string; board: string }[]) {
  for (const board of new Set(placements.map((placement) => placement.board))) {
    const ids = placements.filter((placement) => placement.board === board).map((placement) => placement.copyId);
    await put(tx, userId, ids, { deckId, board });
  }
}

async function labels(tx: Tx, copies: { cardId: string; finish: string }[]): Promise<string[]> {
  if (copies.length === 0) return [];
  const cards = await tx.card.findMany({
    where: { id: { in: [...new Set(copies.map((copy) => copy.cardId))] } },
    select: { id: true, set: true, collector_number: true },
  });
  const byId = new Map(cards.map((card) => [card.id, card]));
  return copies.map((copy) => {
    const card = byId.get(copy.cardId);
    return copyLabel({ setCode: card?.set ?? null, collectorNumber: card?.collector_number ?? null, finish: copy.finish });
  });
}

/**
 * After a deck asks for less, or its cards changed boards: copies follow their
 * card to its new board, and the ones with no slot left go back to your
 * collection as free. Never takes a copy out of the collection.
 */
async function settle(tx: Tx, userId: string, deck: DeckRef, actionId: string): Promise<FreeCopy[]> {
  const { entries, spare } = await readDeck(tx, userId, deck.id);
  if (spare.length === 0) return [];
  const moved = placeIn(deck, entries, spare);
  await putOnBoards(tx, userId, deck.id, moved);
  const movedIds = new Set(moved.map((placement) => placement.copyId));
  const out = spare.filter((copy) => !movedIds.has(copy.id));
  await put(tx, userId, out.map((copy) => copy.id), null);
  await record(tx, userId, actionId, "freed", out.map((copy) => ({ copyId: copy.id, deck, board: copy.board })));
  return out;
}

/**
 * Pulls free copies into the deck for the rows that just got cards: the same
 * printing and finish first, then another finish, then other art, unless the
 * row wants its exact printing. Never touches a copy in another deck.
 */
async function pullIn(tx: Tx, userId: string, deck: DeckRef, added: (RowRef & { count: number })[], actionId: string) {
  const { entries } = await readDeck(tx, userId, deck.id);
  const wanted = new Map(added.map((row) => [`${row.board}\u0000${row.cardId}`, row.count]));
  const rows = entries.flatMap((entry) => {
    const room = Math.min(wanted.get(`${entry.board}\u0000${entry.cardId}`) ?? 0, openSlots(entry));
    return room > 0 ? [{ ...entry, count: room, proxies: 0, held: 0 }] : [];
  });
  if (rows.length === 0) return { used: [], elsewhere: [] };

  const cardIds = await printingsOf(tx, rows.map((row) => row.cardId));
  const copies = await tx.cardCopy.findMany({
    where: { userId, leftAt: null, collection: { deletedAt: null }, cardId: { in: cardIds } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, cardId: true, finish: true, deckId: true, deck: { select: { name: true } } },
  });
  const keyOf = await oracleKeys(tx, copies.map((copy) => copy.cardId));
  const free = copies
    .filter((copy) => copy.deckId === null)
    .map((copy) => ({ id: copy.id, cardId: copy.cardId, finish: copy.finish, oracleKey: keyOf(copy.cardId) }));
  const placements = placeIn(deck, rows, free);
  await putOnBoards(tx, userId, deck.id, placements);
  await record(tx, userId, actionId, "placed", placements.map(({ copyId, board }) => ({ copyId, deck, board })));

  const byId = new Map(free.map((copy) => [copy.id, copy]));
  const exact = rows.every((row) => row.exactPrinting);
  const elsewhere =
    placements.length > 0
      ? []
      : copies.filter(
          (copy) => copy.deckId && copy.deckId !== deck.id && (!exact || rows.some((row) => row.cardId === copy.cardId)),
        );
  return {
    used: placements.map((placement) => byId.get(placement.copyId)!),
    elsewhere: [...new Set(elsewhere.map((copy) => copy.deck?.name ?? "another deck"))],
  };
}

async function printingsOf(tx: Tx, cardIds: string[]): Promise<string[]> {
  const own = await tx.card.findMany({ where: { id: { in: cardIds } }, select: { oracle_id: true } });
  const oracles = own.flatMap((card) => (card.oracle_id ? [card.oracle_id] : []));
  const printings = oracles.length
    ? await tx.card.findMany({ where: { oracle_id: { in: oracles } }, select: { id: true } })
    : [];
  return [...new Set([...cardIds, ...printings.map((card) => card.id)])];
}

/**
 * Changes a deck and moves your copies to match, in one go (issue 206, step
 * 3). `write` changes the deck's rows and says which ones got cards. Copies
 * with no slot left go back to your collection, and free copies fill the new
 * cards. All under your copies lock, so two quick taps never use one copy twice.
 */
export async function changeDeck<T>(
  db: Db,
  userId: string,
  deck: DeckRef,
  write: (tx: Tx) => Promise<{ result: T; added?: (RowRef & { count: number })[] }>,
): Promise<{ result: T; copies: CopyMove }> {
  return withCopyLock(db, userId, async (tx) => {
    await syncInside(tx, userId);
    const { result, added = [] } = await write(tx);
    const actionId = randomUUID();
    const freed = await settle(tx, userId, deck, actionId);
    const { used, elsewhere } = added.length
      ? await pullIn(tx, userId, deck, added, actionId)
      : { used: [], elsewhere: [] };
    return {
      result,
      copies: {
        actionId: used.length + freed.length > 0 ? actionId : null,
        used: await labels(tx, used),
        freed: await labels(tx, freed),
        elsewhere,
      },
    };
  });
}

/** Frees every copy in a deck that's being deleted, so other decks can use them. */
export async function emptyDeck<T>(db: Db, userId: string, deck: DeckRef, write: (tx: Tx) => Promise<T>): Promise<T> {
  return withCopyLock(db, userId, async (tx) => {
    const copies = await tx.cardCopy.findMany({
      where: { userId, deckId: deck.id, leftAt: null },
      select: { id: true, board: true },
    });
    await tx.cardCopy.updateMany({ where: { userId, deckId: deck.id }, data: { deckId: null, board: null } });
    await record(tx, userId, randomUUID(), "freed", copies.map((copy) => ({ copyId: copy.id, deck, board: copy.board })));
    return write(tx);
  });
}

export type UseCopyResult = { actionId: string; used: string; fromDeck: string | null; replaced: string | null };

/**
 * Puts the one copy you picked into a deck card's open slot: "use it" for a
 * free copy, "move here" for one sitting in another deck, whose slot opens up.
 * `replaceId` swaps: that copy leaves this card's slot and goes back to your
 * collection first (issue 207).
 */
export async function putCopyInDeck(
  db: Db,
  userId: string,
  deck: DeckRef,
  input: RowRef & { copyId: string; replaceId?: string },
): Promise<UseCopyResult> {
  return withCopyLock(db, userId, async (tx) => {
    await syncInside(tx, userId);
    const copy = await tx.cardCopy.findFirst({
      where: { id: input.copyId, userId, leftAt: null, collection: { deletedAt: null } },
      select: { id: true, cardId: true, finish: true, deckId: true, board: true, deck: { select: { name: true } } },
    });
    if (!copy) throw new TRPCError({ code: "NOT_FOUND", message: "That copy isn't in your collection anymore" });
    if (copy.deckId === deck.id) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "That copy is already in this deck" });
    }

    const { entries } = await readDeck(tx, userId, deck.id);
    const row = entries.find((entry) => entry.cardId === input.cardId && entry.board === input.board);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That card isn't in your deck" });
    const keyOf = await oracleKeys(tx, [copy.cardId]);
    if (keyOf(copy.cardId) !== row.oracleKey) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "That's a copy of a different card" });
    }
    if (row.exactPrinting && copy.cardId !== row.cardId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "This deck card wants its exact printing" });
    }
    const replaced = input.replaceId
      ? await tx.cardCopy.findFirst({
          where: { id: input.replaceId, userId, deckId: deck.id, board: input.board, leftAt: null },
          select: { id: true, cardId: true, finish: true },
        })
      : null;
    if (input.replaceId && (!replaced || (await oracleKeys(tx, [replaced.cardId]))(replaced.cardId) !== row.oracleKey)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The copy to swap out isn't in this deck anymore" });
    }
    if (!replaced && openSlots(row) === 0) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Every copy this deck asks for is already filled" });
    }

    const actionId = randomUUID();
    if (replaced) {
      await put(tx, userId, [replaced.id], null);
      await record(tx, userId, actionId, "freed", [{ copyId: replaced.id, deck, board: input.board }]);
    }
    if (copy.deckId) {
      const from = { id: copy.deckId, name: copy.deck?.name ?? null };
      await record(tx, userId, actionId, "freed", [{ copyId: copy.id, deck: from, board: copy.board }]);
    }
    await put(tx, userId, [copy.id], { deckId: deck.id, board: input.board });
    await record(tx, userId, actionId, "placed", [{ copyId: copy.id, deck, board: input.board }]);
    const [used, out] = await labels(tx, replaced ? [copy, replaced] : [copy]);
    return {
      actionId,
      used: used ?? "a copy",
      fromDeck: copy.deckId ? (copy.deck?.name ?? "another deck") : null,
      replaced: out ?? null,
    };
  });
}

/**
 * Puts the copies of one action back where they were. A copy that moved again
 * since stays put, and so does one whose old deck is gone or has filled its slot.
 */
async function undoMoves(tx: Tx, userId: string, actionId: string): Promise<number> {
  const events = await tx.copyEvent.findMany({
    where: { userId, actionId },
    orderBy: { createdAt: "asc" },
    select: { copyId: true, kind: true, deckId: true, deckName: true, board: true },
  });
  const byCopy = new Map<string, typeof events>();
  for (const event of events) byCopy.set(event.copyId, [...(byCopy.get(event.copyId) ?? []), event]);
  if (byCopy.size === 0) return 0;

  const copies = await tx.cardCopy.findMany({
    where: { userId, leftAt: null, id: { in: [...byCopy.keys()] } },
    select: { id: true, cardId: true, finish: true, deckId: true, board: true },
  });
  const placeOf = (event: (typeof events)[number]): Place =>
    event.deckId ? { deckId: event.deckId, board: event.board ?? "main" } : null;
  const undoId = randomUUID();

  // Everything comes out first, so a copy going home finds its slot open.
  const out: { copy: (typeof copies)[number]; home: Place }[] = [];
  for (const copy of copies) {
    const mine = byCopy.get(copy.id)!;
    const first = mine[0]!;
    const last = mine[mine.length - 1]!;
    const left = last.kind === "placed" ? placeOf(last) : null;
    if (copy.deckId !== (left?.deckId ?? null) || (left && copy.board !== left.board)) continue;
    if (left) {
      await record(tx, userId, undoId, "freed", [
        { copyId: copy.id, deck: { id: left.deckId, name: last.deckName }, board: left.board },
      ]);
    }
    out.push({ copy, home: first.kind === "freed" ? placeOf(first) : null });
  }
  await put(tx, userId, out.map(({ copy }) => copy.id), null);

  for (const { copy, home } of out) {
    if (!home) continue;
    const deck = await tx.deck.findFirst({ where: { id: home.deckId, userId, deletedAt: null }, select: { id: true, name: true } });
    if (!deck) continue;
    const { entries } = await readDeck(tx, userId, deck.id);
    const oracleKey = (await oracleKeys(tx, [copy.cardId]))(copy.cardId);
    const back = placeIn(deck, entries.filter((entry) => entry.board === home.board), [{ ...copy, oracleKey }]);
    if (back.length === 0) continue;
    await put(tx, userId, [copy.id], home);
    await record(tx, userId, undoId, "placed", [{ copyId: copy.id, deck, board: home.board }]);
  }
  return out.length;
}

/** Takes back one "use it" or "move here". */
export async function undoCopyMove(db: Db, userId: string, actionId: string): Promise<{ moved: number }> {
  return withCopyLock(db, userId, async (tx) => ({ moved: await undoMoves(tx, userId, actionId) }));
}

/**
 * Takes back one + or - on a deck card: the count first, then exactly the
 * copy that tap moved. `row` is how the row looked, for a card that left the deck.
 */
export async function undoDeckStep(
  db: Db,
  userId: string,
  deck: DeckRef,
  input: RowRef & { step: "added" | "removed"; actionId: string | null; row?: RowDetails },
): Promise<{ moved: number }> {
  return withCopyLock(db, userId, async (tx) => {
    const where = { deckId: deck.id, cardId: input.cardId, board: input.board };
    let moved = 0;
    if (input.step === "added") {
      // The copy comes out first, so it's the one that leaves and not another.
      if (input.actionId) moved = await undoMoves(tx, userId, input.actionId);
      const lowered = await tx.cardsOnDecks.updateMany({ where: { ...where, count: { gt: 1 } }, data: { count: { decrement: 1 } } });
      if (lowered.count === 0) await tx.cardsOnDecks.deleteMany({ where });
      await settle(tx, userId, deck, randomUUID());
    } else {
      await tx.cardsOnDecks.upsert({
        where: { deckId_cardId_board: where },
        create: { ...where, count: 1, ...input.row },
        update: { count: { increment: 1 } },
      });
      if (input.actionId) moved = await undoMoves(tx, userId, input.actionId);
    }
    return { moved };
  });
}
