import { randomUUID } from "node:crypto";

import { type Prisma, type PrismaClient } from "@prisma/client";

import { proposeForUser, syncInside, withCopyLock } from "~/server/copies/sync";
import { normalImageUrl } from "~/utils/cardImage";
import { copyLabel } from "~/utils/copies/slots";
import { deckArtCrop } from "~/utils/deck/deckCardView";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export type ReviewLine = {
  /** The deck card this fills, and how many of it go in. */
  cardId: string;
  cardName: string;
  board: string;
  count: number;
  /** "DOM 168 nonfoil" for each copy, in order. */
  copies: string[];
  /** True when any copy is another printing or finish than the deck lists. */
  otherVersion: boolean;
  /** The deck card's picture. */
  image: string | null;
  /** The collections the copies come from, each named once. */
  from: string[];
};

export type ReviewDeck = {
  deckId: string;
  name: string;
  built: boolean;
  /** Art for the deck: its commander's, else the first card going in. */
  cover: string | null;
  /** Copies that would go in now. */
  placing: number;
  /** Slots already filled, by copies sitting in the deck. */
  filled: number;
  missing: number;
  proxies: number;
  lines: ReviewLine[];
};

export type PlacementReview = {
  decks: ReviewDeck[];
  placing: number;
};

/**
 * The review of where your free copies would go in your decks (issue 206,
 * step 2b): one entry per deck that would get copies, in the order they get
 * them (Built decks first). Nothing moves here.
 */
export async function placementReview(db: Db | Tx, userId: string): Promise<PlacementReview> {
  const proposal = await proposeForUser(db, userId);
  const copyIds = proposal.placements.map((placement) => placement.copyId);
  const deckIds = proposal.decks.map((deck) => deck.deckId);
  const [copies, built, commanders] = await Promise.all([
    copyIds.length
      ? db.cardCopy.findMany({
          where: { id: { in: copyIds } },
          select: { id: true, cardId: true, finish: true, collection: { select: { name: true } } },
        })
      : [],
    db.deck.findMany({ where: { userId, deletedAt: null, built: true }, select: { id: true } }),
    deckIds.length
      ? db.cardsOnDecks.findMany({ where: { deckId: { in: deckIds }, board: "commander" }, select: { deckId: true, cardId: true } })
      : [],
  ]);
  const deckCardIds = proposal.placements.map((placement) => placement.cardId);
  const cardIds = [...new Set([...copies.map((copy) => copy.cardId), ...deckCardIds, ...commanders.map((c) => c.cardId)])];
  const cards = cardIds.length
    ? await db.card.findMany({
        where: { id: { in: cardIds } },
        select: { id: true, set: true, collector_number: true, image_uris: true, card_faces: true },
      })
    : [];
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const labelOf = new Map(
    copies.map((copy) => {
      const printing = cardById.get(copy.cardId);
      return [
        copy.id,
        copyLabel({ setCode: printing?.set ?? null, collectorNumber: printing?.collector_number ?? null, finish: copy.finish }),
      ];
    }),
  );
  const collectionOf = new Map(copies.map((copy) => [copy.id, copy.collection.name ?? "A collection"]));
  const commanderOf = new Map<string, string>();
  for (const entry of commanders) if (!commanderOf.has(entry.deckId)) commanderOf.set(entry.deckId, entry.cardId);
  const imageOf = (cardId: string) => {
    const card = cardById.get(cardId);
    return card ? normalImageUrl(card) : null;
  };
  const artOf = (cardId: string | undefined) => {
    const card = cardId ? cardById.get(cardId) : undefined;
    return card ? deckArtCrop(card) : null;
  };
  const builtIds = new Set(built.map((deck) => deck.id));

  const decks: ReviewDeck[] = proposal.decks.flatMap((deck) => {
    const mine = proposal.placements.filter((placement) => placement.deckId === deck.deckId);
    if (mine.length === 0) return [];
    const lines = new Map<string, ReviewLine>();
    for (const placement of mine) {
      const key = `${placement.board}\u0000${placement.cardId}`;
      const line = lines.get(key) ?? {
        cardId: placement.cardId,
        cardName: proposal.cardNames[placement.cardId] ?? placement.cardId,
        board: placement.board,
        count: 0,
        copies: [],
        otherVersion: false,
        image: imageOf(placement.cardId),
        from: [],
      };
      line.count += 1;
      line.copies.push(labelOf.get(placement.copyId) ?? "a copy");
      const from = collectionOf.get(placement.copyId) ?? "A collection";
      if (!line.from.includes(from)) line.from.push(from);
      line.otherVersion ||= placement.otherVersion;
      lines.set(key, line);
    }
    return [
      {
        deckId: deck.deckId,
        name: deck.name,
        built: builtIds.has(deck.deckId),
        cover: artOf(commanderOf.get(deck.deckId)) ?? artOf(mine[0]?.cardId),
        placing: mine.length,
        filled: deck.filled - mine.length,
        missing: deck.missing,
        proxies: deck.proxies,
        lines: [...lines.values()].sort((a, b) => a.cardName.localeCompare(b.cardName)),
      },
    ];
  });
  return { decks, placing: decks.reduce((sum, deck) => sum + deck.placing, 0) };
}

export type ApplyResult = {
  /** Groups this apply's events, for Undo. Null when nothing moved. */
  actionId: string | null;
  placed: number;
  decks: { deckId: string; name: string; placed: number }[];
};

/**
 * Puts your free copies into your decks, as the review shows them, and only
 * after you okay it. `deckIds` limits it to those decks. Works it out again
 * under the lock, so a copy that moved since the review is never placed
 * twice. Each copy gets a "placed" event sharing one action id.
 */
export async function applyPlacements(db: Db, userId: string, deckIds?: string[]): Promise<ApplyResult> {
  return withCopyLock(db, userId, async (tx) => {
    await syncInside(tx, userId);
    const proposal = await proposeForUser(tx, userId);
    const only = deckIds ? new Set(deckIds) : null;
    const chosen = proposal.placements.filter((placement) => !only || only.has(placement.deckId));
    if (chosen.length === 0) return { actionId: null, placed: 0, decks: [] };

    const actionId = randomUUID();
    const now = new Date();
    const deckName = new Map(proposal.decks.map((deck) => [deck.deckId, deck.name]));
    const groups = new Map<string, { deckId: string; board: string; ids: string[] }>();
    for (const placement of chosen) {
      const key = `${placement.deckId}\u0000${placement.board}`;
      const group = groups.get(key) ?? { deckId: placement.deckId, board: placement.board, ids: [] };
      group.ids.push(placement.copyId);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      await tx.cardCopy.updateMany({
        where: { id: { in: group.ids }, userId, deckId: null, leftAt: null },
        data: { deckId: group.deckId, board: group.board },
      });
    }
    await tx.copyEvent.createMany({
      data: chosen.map((placement) => ({
        copyId: placement.copyId,
        userId,
        kind: "placed",
        deckId: placement.deckId,
        deckName: deckName.get(placement.deckId) ?? null,
        board: placement.board,
        actionId,
        createdAt: now,
      })),
    });

    const perDeck = new Map<string, number>();
    for (const placement of chosen) perDeck.set(placement.deckId, (perDeck.get(placement.deckId) ?? 0) + 1);
    return {
      actionId,
      placed: chosen.length,
      decks: [...perDeck].map(([id, placed]) => ({ deckId: id, name: deckName.get(id) ?? "a deck", placed })),
    };
  });
}

/**
 * Takes back one apply: every copy it placed that still sits where it went
 * comes back out as free, with a "freed" event. Copies that moved since stay
 * where they are.
 */
export async function undoPlacements(db: Db, userId: string, actionId: string): Promise<{ freed: number }> {
  return withCopyLock(db, userId, async (tx) => {
    const placed = await tx.copyEvent.findMany({
      where: { userId, actionId, kind: "placed" },
      select: { copyId: true, deckId: true, deckName: true, board: true },
    });
    if (placed.length === 0) return { freed: 0 };
    const still = await tx.cardCopy.findMany({
      where: { userId, leftAt: null, id: { in: placed.map((event) => event.copyId) } },
      select: { id: true, deckId: true, board: true },
    });
    const byCopy = new Map(still.map((copy) => [copy.id, copy]));
    const back = placed.filter((event) => {
      const copy = byCopy.get(event.copyId);
      return copy?.deckId === event.deckId && copy.board === event.board;
    });
    if (back.length === 0) return { freed: 0 };

    const undoId = randomUUID();
    const now = new Date();
    await tx.cardCopy.updateMany({
      where: { id: { in: back.map((event) => event.copyId) }, userId },
      data: { deckId: null, board: null },
    });
    await tx.copyEvent.createMany({
      data: back.map((event) => ({
        copyId: event.copyId,
        userId,
        kind: "freed",
        deckId: event.deckId,
        deckName: event.deckName,
        board: event.board,
        actionId: undoId,
        createdAt: now,
      })),
    });
    return { freed: back.length };
  });
}
