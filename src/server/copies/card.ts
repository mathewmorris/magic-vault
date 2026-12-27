import { type Prisma, type PrismaClient } from "@prisma/client";

import { proposeForUser } from "~/server/copies/sync";
import { normalImageUrl } from "~/utils/cardImage";
import { priceFor } from "~/utils/price";
import { buildSlots, slotCounts, type ElsewhereCopy, type Slot, type SlotCopy } from "~/utils/copies/slots";

type Db = PrismaClient;

export type OtherCopy = SlotCopy & {
  where: { kind: "free" } | { kind: "deck"; deckId: string; deckName: string; proposed: boolean };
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

const printingSelect = {
  id: true,
  set: true,
  collector_number: true,
  image_uris: true,
  card_faces: true,
  price: { select: { prices: true } },
} satisfies Prisma.CardSelect;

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
        select: printingSelect,
      })
    : await db.card.findMany({ where: { id: input.cardId }, select: printingSelect });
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
      image: printing ? normalImageUrl(printing) : null,
      // Never another finish's price: a foil and a nonfoil differ a lot.
      priceCents: printing ? priceFor(printing.price?.prices, copy.finish) : null,
    };
  };
  const copyById = new Map(copies.map((copy) => [copy.id, copy]));
  const deckName = new Map(proposal.decks.map((d) => [d.deckId, d.name]));
  const proposedFor = new Map(
    proposal.placements.filter((p) => copyById.has(p.copyId)).map((p) => [p.copyId, p]),
  );

  const here = copies.filter((copy) => copy.deckId === deck.id && (copy.board ?? "main") === input.board);
  const proposedHere = copies.filter((copy) => {
    const placement = proposedFor.get(copy.id);
    return placement?.deckId === deck.id && placement.board === input.board && placement.cardId === input.cardId;
  });
  const elsewhere = copies.flatMap((copy): ElsewhereCopy[] => {
    if (copy.deckId && copy.deckId !== deck.id) {
      return [{ deckId: copy.deckId, deckName: copy.deck?.name ?? "another deck", proposed: false, copy: toSlotCopy(copy) }];
    }
    const placement = proposedFor.get(copy.id);
    if (!copy.deckId && placement && placement.deckId !== deck.id) {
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

  const slots = buildSlots({
    count: entry.count,
    proxies: entry.proxies,
    here: here.map(toSlotCopy),
    proposedHere: proposedHere.map(toSlotCopy),
    elsewhere: elsewhere.filter((other) => !entry.exactPrinting || other.copy.cardId === input.cardId),
  });

  const inSlots = new Set(slots.flatMap((slot) => ("copy" in slot ? [slot.copy.copyId] : [])));
  const otherCopies = copies
    .filter((copy) => !inSlots.has(copy.id))
    .map((copy): OtherCopy => {
      const slotCopy = toSlotCopy(copy);
      if (copy.deckId) {
        return {
          ...slotCopy,
          where: { kind: "deck", deckId: copy.deckId, deckName: copy.deck?.name ?? "another deck", proposed: false },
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
