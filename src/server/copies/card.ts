import { type PrismaClient } from "@prisma/client";

import { proposeForUser } from "~/server/copies/sync";
import { ownershipKey } from "~/utils/deck/ownership";
import { normalImageUrl } from "~/utils/cardImage";
import { buildSlots, slotCounts, type ElsewhereCopy, type Slot, type SlotCopy } from "~/utils/copies/slots";

type Db = PrismaClient;

export type OtherCopy = SlotCopy & {
  where:
    | { kind: "free" }
    /** board: where the copy sits, or would go, in that deck. */
    | { kind: "deck"; deckId: string; deckName: string; proposed: boolean; board?: string };
};

export type CopyHistoryLine = {
  kind: string;
  deckName: string | null;
  createdAt: Date;
  copy: Pick<SlotCopy, "setCode" | "collectorNumber" | "finish">;
};

export type CardInDeck = {
  cardId: string;
  name: string;
  /** The deck card's picture. */
  image: string | null;
  deckName: string;
  board: string;
  count: number;
  proxies: number;
  exactPrinting: boolean;
  slots: Slot[];
  counts: ReturnType<typeof slotCounts>;
  /** Your copies of the card (any printing) that don't fill a slot of this row. */
  otherCopies: OtherCopy[];
  /** The latest moves of those copies, newest first. */
  history: CopyHistoryLine[];
};

const HISTORY_LINES = 10;

/**
 * One deck card, slot by slot, with your other copies of it and their
 * history: what the drawer shows (issue 206, step 2). Read only. Returns null
 * when the deck isn't yours or doesn't list the card on that board.
 */
export async function cardInDeck(
  db: Db,
  userId: string,
  input: { deckId: string; cardId: string; board: string },
): Promise<CardInDeck | null> {
  const deck = await db.deck.findFirst({
    where: { id: input.deckId, userId, deletedAt: null },
    select: {
      id: true,
      name: true,
      cardEntries: {
        where: { cardId: input.cardId, board: input.board },
        select: { count: true, proxies: true, exactPrinting: true },
      },
    },
  });
  const entry = deck?.cardEntries[0];
  if (!deck || !entry) return null;

  const card = await db.card.findUnique({
    where: { id: input.cardId },
    select: { name: true, oracle_id: true, image_uris: true, card_faces: true },
  });
  // Every printing of the card, since any version fills a slot unless the row asks for its exact one.
  const printings = card?.oracle_id
    ? await db.card.findMany({
        where: { oracle_id: card.oracle_id },
        select: { id: true, set: true, collector_number: true },
      })
    : await db.card.findMany({ where: { id: input.cardId }, select: { id: true, set: true, collector_number: true } });
  const printingById = new Map(printings.map((printing) => [printing.id, printing]));

  const [copies, proposal] = await Promise.all([
    db.cardCopy.findMany({
      where: { userId, leftAt: null, collection: { deletedAt: null }, cardId: { in: [...printingById.keys()] } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        cardId: true,
        finish: true,
        deckId: true,
        board: true,
        collection: { select: { name: true } },
        deck: { select: { name: true } },
      },
    }),
    proposeForUser(db, userId),
  ]);

  const toSlotCopy = (copy: (typeof copies)[number]): SlotCopy => {
    const printing = printingById.get(copy.cardId);
    return {
      copyId: copy.id,
      cardId: copy.cardId,
      setCode: printing?.set ?? null,
      collectorNumber: printing?.collector_number ?? null,
      finish: copy.finish,
      collectionName: copy.collection.name ?? "a collection",
    };
  };
  const copyById = new Map(copies.map((copy) => [copy.id, copy]));
  const deckName = new Map(proposal.decks.map((d) => [d.deckId, d.name]));
  const proposedFor = new Map(
    proposal.placements.filter((p) => copyById.has(p.copyId)).map((p) => [p.copyId, p]),
  );

  const slots = slotsForEntry({
    deckId: deck.id,
    entry: { cardId: input.cardId, board: input.board, ...entry },
    copies,
    proposedFor,
    deckName,
    toSlotCopy,
  });

  const inSlots = new Set(slots.flatMap((slot) => ("copy" in slot ? [slot.copy.copyId] : [])));
  const otherCopies = copies
    .filter((copy) => !inSlots.has(copy.id))
    .map((copy): OtherCopy => {
      const slotCopy = toSlotCopy(copy);
      if (copy.deckId) {
        return {
          ...slotCopy,
          where: {
            kind: "deck",
            deckId: copy.deckId,
            deckName: copy.deck?.name ?? "another deck",
            proposed: false,
            board: copy.board ?? "main",
          },
        };
      }
      const placement = proposedFor.get(copy.id);
      if (placement) {
        return {
          ...slotCopy,
          where: {
            kind: "deck",
            deckId: placement.deckId,
            deckName: deckName.get(placement.deckId) ?? "another deck",
            proposed: true,
            board: placement.board,
          },
        };
      }
      return { ...slotCopy, where: { kind: "free" } };
    });

  const events = await db.copyEvent.findMany({
    where: { userId, copyId: { in: copies.map((copy) => copy.id) } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LINES,
    select: { kind: true, deckName: true, createdAt: true, copyId: true },
  });
  const history: CopyHistoryLine[] = events.map((event) => {
    const copy = copyById.get(event.copyId);
    const slotCopy = copy ? toSlotCopy(copy) : { setCode: null, collectorNumber: null, finish: "nonfoil" };
    return {
      kind: event.kind,
      deckName: event.deckName,
      createdAt: event.createdAt,
      copy: { setCode: slotCopy.setCode, collectorNumber: slotCopy.collectorNumber, finish: slotCopy.finish },
    };
  });

  return {
    cardId: input.cardId,
    name: card?.name ?? input.cardId,
    image: card ? normalImageUrl(card) : null,
    deckName: deck.name,
    board: input.board,
    count: entry.count,
    proxies: entry.proxies,
    exactPrinting: entry.exactPrinting,
    slots,
    counts: slotCounts(slots),
    otherCopies,
    history,
  };
}

type LiveCopy = {
  id: string;
  cardId: string;
  deckId: string | null;
  board: string | null;
  deck: { name: string } | null;
};

/**
 * One deck row's slots, from your copies of that card (any printing): the
 * ones on this board first, then proxies, then free copies proposed here,
 * then copies sitting in or proposed to another deck, then missing. The
 * drawer and the deck page's pill both count from this, so they agree.
 */
export function slotsForEntry<C extends LiveCopy>(input: {
  deckId: string;
  entry: { cardId: string; board: string; count: number; proxies: number; exactPrinting: boolean };
  copies: C[];
  proposedFor: Map<string, { deckId: string; board: string; cardId: string }>;
  deckName: Map<string, string>;
  toSlotCopy: (copy: C) => SlotCopy;
}): Slot[] {
  const { deckId, entry, copies, proposedFor, deckName, toSlotCopy } = input;
  const here = copies.filter((copy) => copy.deckId === deckId && (copy.board ?? "main") === entry.board);
  const proposedHere = copies.filter((copy) => {
    const placement = proposedFor.get(copy.id);
    return placement?.deckId === deckId && placement.board === entry.board && placement.cardId === entry.cardId;
  });
  const elsewhere = copies.flatMap((copy): ElsewhereCopy[] => {
    if (copy.deckId && copy.deckId !== deckId) {
      return [{ deckId: copy.deckId, deckName: copy.deck?.name ?? "another deck", proposed: false, copy: toSlotCopy(copy) }];
    }
    const placement = proposedFor.get(copy.id);
    if (!copy.deckId && placement && placement.deckId !== deckId) {
      return [
        {
          deckId: placement.deckId,
          deckName: deckName.get(placement.deckId) ?? "another deck",
          proposed: true,
          copy: toSlotCopy(copy),
        },
      ];
    }
    return [];
  });
  return buildSlots({
    count: entry.count,
    proxies: entry.proxies,
    here: here.map(toSlotCopy),
    proposedHere: proposedHere.map(toSlotCopy),
    elsewhere: elsewhere.filter((other) => !entry.exactPrinting || other.copy.cardId === entry.cardId),
  });
}

/** One deck row's numbers on the deck page: how many of its count are covered, and how many are missing. */
export type RowSlots = { cardId: string; board: string; covered: number; missing: number };

/**
 * Every row of your deck, counted the way the drawer counts it, so the pill,
 * its Add button and "Cards I need" match the drawer (Mat, Dec 31): a copy
 * already used by another board of this deck doesn't count twice. Brings
 * your copies in step with your collection first. Empty when the deck isn't
 * yours or is gone, so the page falls back to its own count.
 */
export async function deckRowSlots(db: Db, userId: string, deckId: string): Promise<RowSlots[]> {
  const deck = await db.deck.findFirst({
    where: { id: deckId, userId },
    select: {
      id: true,
      cardEntries: { select: { cardId: true, board: true, count: true, proxies: true, exactPrinting: true } },
    },
  });
  if (!deck || deck.cardEntries.length === 0) return [];

  const [copies, proposal] = await Promise.all([
    db.cardCopy.findMany({
      where: { userId, leftAt: null, collection: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, cardId: true, finish: true, deckId: true, board: true, deck: { select: { name: true } } },
    }),
    proposeForUser(db, userId),
  ]);
  const cardIds = [...new Set([...deck.cardEntries.map((entry) => entry.cardId), ...copies.map((copy) => copy.cardId)])];
  const cards = await db.card.findMany({ where: { id: { in: cardIds } }, select: { id: true, oracle_id: true } });
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const keyOf = (cardId: string) => {
    const card = cardById.get(cardId);
    return card ? ownershipKey(card) : `card:${cardId}`;
  };
  const byKey = new Map<string, typeof copies>();
  for (const copy of copies) {
    const key = keyOf(copy.cardId);
    const list = byKey.get(key);
    if (list) list.push(copy);
    else byKey.set(key, [copy]);
  }
  const proposedFor = new Map(proposal.placements.map((p) => [p.copyId, p]));
  const deckName = new Map(proposal.decks.map((d) => [d.deckId, d.name]));
  const toSlotCopy = (copy: (typeof copies)[number]): SlotCopy => ({
    copyId: copy.id,
    cardId: copy.cardId,
    setCode: null,
    collectorNumber: null,
    finish: copy.finish,
    collectionName: "",
  });

  return deck.cardEntries.map((entry) => {
    const slots = slotsForEntry({
      deckId: deck.id,
      entry,
      copies: byKey.get(keyOf(entry.cardId)) ?? [],
      proposedFor,
      deckName,
      toSlotCopy,
    });
    const missing = slotCounts(slots).missing;
    return { cardId: entry.cardId, board: entry.board, covered: Math.max(0, entry.count) - missing, missing };
  });
}
