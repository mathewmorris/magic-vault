import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";

import { callerFor, createCollection, createUser, prisma } from "~/test/integration/helpers";

// Smart adds on the deck side (issue 206, step 3) against a real Postgres database.
const FLAG = "NEXT_PUBLIC_FEATURE_COPY_TRACKING";
const original = process.env[FLAG];
beforeEach(async () => {
  process.env[FLAG] = "on";
  await prisma.card.createMany({
    data: [
      ["bolt-m10", "bolt", "m10", "146"],
      ["bolt-a25", "bolt", "a25", "141"],
      ["ring-cmm", "ring", "cmm", "410"],
    ].map(([id, oracle_id, set, collector_number]) => ({
      id: id!,
      name: oracle_id === "bolt" ? "Lightning Bolt" : "Sol Ring",
      scryfall_uri: `https://scryfall.com/card/${id}`,
      image_status: "highres_scan",
      layout: "normal",
      oracle_id,
      set,
      collector_number,
      finishes: ["nonfoil", "foil"],
    })),
  });
});
afterEach(() => {
  if (original === undefined) delete process.env[FLAG];
  else process.env[FLAG] = original;
});

type Own = { cardId: string; finish?: string; count?: number };

/** A signed-in player with these cards in one binder, and an empty deck. */
async function setup(own: Own[]) {
  const me = await createUser();
  const binder = await createCollection(me.id, { name: "Binder" });
  await prisma.cardsOnCollections.createMany({
    data: own.map(({ cardId, finish = "nonfoil", count = 1 }) => ({ collectionId: binder.id, cardId, finish, count })),
  });
  const newDeck = (name: string) => prisma.deck.create({ data: { name, userId: me.id, format: "modern" } });
  const copiesIn = async (deckId: string | null) =>
    (await prisma.cardCopy.findMany({ where: { userId: me.id, deckId, leftAt: null }, orderBy: { cardId: "asc" } })).map(
      (copy) => `${copy.cardId} ${copy.finish}${copy.board ? ` ${copy.board}` : ""}`,
    );
  const countIn = async (deckId: string, cardId: string, board = "main") =>
    (await prisma.cardsOnDecks.findUnique({ where: { deckId_cardId_board: { deckId, cardId, board } } }))?.count ?? 0;
  return { me, binder, deck: await newDeck("Burn"), newDeck, caller: callerFor(me.id), copiesIn, countIn };
}

describe("adding a card to a deck", () => {
  test("uses the same printing and finish, then another finish, then other art, then it's missing", async () => {
    const { deck, caller, copiesIn, countIn } = await setup([
      { cardId: "bolt-a25" },
      { cardId: "bolt-m10", finish: "foil" },
      { cardId: "bolt-m10" },
    ]);
    const add = async () => (await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" })).copies;

    expect(await add()).toMatchObject({ used: ["M10 146 nonfoil"], freed: [], elsewhere: [] });
    expect(await add()).toMatchObject({ used: ["M10 146 foil"] });
    expect(await add()).toMatchObject({ used: ["A25 141 nonfoil"] });
    expect(await add()).toEqual({ actionId: null, used: [], freed: [], elsewhere: [] });
    expect(await countIn(deck.id, "bolt-m10")).toBe(4);
    expect(await copiesIn(null)).toEqual([]);
  });

  test("never takes a copy from another deck, and says where it is", async () => {
    const { deck, newDeck, caller, copiesIn } = await setup([{ cardId: "bolt-m10" }]);
    const elves = await newDeck("Elves");
    await caller.deck.addCard({ deckId: elves.id, cardId: "bolt-m10" });

    const { copies } = await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    expect(copies).toEqual({ actionId: null, used: [], freed: [], elsewhere: ["Elves"] });
    expect(await copiesIn(elves.id)).toEqual(["bolt-m10 nonfoil main"]);
  });

  test("a card that wants its exact printing only takes that one", async () => {
    const { deck, caller, copiesIn } = await setup([{ cardId: "bolt-a25" }]);
    await prisma.cardsOnDecks.create({
      data: { deckId: deck.id, cardId: "bolt-m10", board: "main", count: 1, exactPrinting: true },
    });

    const { copies } = await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    expect(copies?.used).toEqual([]);
    expect(await copiesIn(null)).toEqual(["bolt-a25 nonfoil"]);
  });

  test("two quick taps never use the same copy twice", async () => {
    const { deck, caller, copiesIn, countIn } = await setup([{ cardId: "bolt-m10" }]);
    const add = () => caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    const both = await Promise.all([add(), add()]);

    expect(both.map(({ copies }) => copies?.used.length).sort()).toEqual([0, 1]);
    expect(await countIn(deck.id, "bolt-m10")).toBe(2);
    expect(await copiesIn(deck.id)).toHaveLength(1);
  });

  test("Undo takes the card off and frees exactly the copy that went in", async () => {
    const { deck, caller, copiesIn, countIn } = await setup([{ cardId: "bolt-m10" }, { cardId: "bolt-a25" }]);
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });
    const { copies } = await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    await caller.deck.undoStep({ deckId: deck.id, cardId: "bolt-m10", step: "added", actionId: copies!.actionId });

    expect(await countIn(deck.id, "bolt-m10")).toBe(1);
    expect(await copiesIn(deck.id)).toEqual(["bolt-m10 nonfoil main"]);
    expect(await copiesIn(null)).toEqual(["bolt-a25 nonfoil"]);
  });

  test("an import fills its cards, and replace frees the old ones", async () => {
    const { deck, caller, copiesIn } = await setup([{ cardId: "bolt-m10", count: 3 }, { cardId: "ring-cmm" }]);
    await caller.deck.applyImport({ deckId: deck.id, text: "2 Lightning Bolt (M10) 146" });
    expect(await copiesIn(deck.id)).toHaveLength(2);

    await caller.deck.applyImport({ deckId: deck.id, text: "1 Sol Ring (CMM) 410", mode: "replace" });

    expect(await copiesIn(deck.id)).toEqual(["ring-cmm nonfoil main"]);
    expect(await copiesIn(null)).toHaveLength(3);
  });
});

describe("taking a card out of a deck", () => {
  test("frees the other version first, never leaves the collection, and Undo puts it back the same", async () => {
    const { deck, caller, copiesIn, countIn } = await setup([{ cardId: "bolt-m10" }, { cardId: "bolt-a25" }]);
    for (let i = 0; i < 2; i += 1) await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    const first = await caller.deck.removeCard({ deckId: deck.id, cardId: "bolt-m10" });
    expect(first.copies).toMatchObject({ freed: ["A25 141 nonfoil"], used: [] });
    expect(await copiesIn(deck.id)).toEqual(["bolt-m10 nonfoil main"]);

    await caller.deck.setFinish({ deckId: deck.id, cardId: "bolt-m10", finish: "foil" });
    const last = await caller.deck.removeCard({ deckId: deck.id, cardId: "bolt-m10" });
    expect(last).toMatchObject({ removed: true, row: { finish: "foil", proxies: 0, exactPrinting: false } });
    expect(await prisma.cardCopy.count({ where: { leftAt: null } })).toBe(2);

    await caller.deck.undoStep({
      deckId: deck.id,
      cardId: "bolt-m10",
      step: "removed",
      actionId: last.copies!.actionId,
      row: { finish: "foil", proxies: 0, exactPrinting: false },
    });
    expect(await countIn(deck.id, "bolt-m10")).toBe(1);
    expect(await copiesIn(deck.id)).toEqual(["bolt-m10 nonfoil main"]);
    const row = await prisma.cardsOnDecks.findFirstOrThrow({ where: { deckId: deck.id } });
    expect(row.finish).toBe("foil");
  });

  test("lowering a count frees the extras, and a board move takes the copy along", async () => {
    const { deck, caller, copiesIn } = await setup([{ cardId: "bolt-m10", count: 3 }]);
    await caller.deck.setCount({ deckId: deck.id, cardId: "bolt-m10", count: 3 });
    expect(await copiesIn(deck.id)).toHaveLength(3);

    await caller.deck.setCount({ deckId: deck.id, cardId: "bolt-m10", count: 1 });
    expect(await copiesIn(null)).toHaveLength(2);

    await caller.deck.moveCard({ deckId: deck.id, cardId: "bolt-m10", from: "main", to: "side" });
    expect(await copiesIn(deck.id)).toEqual(["bolt-m10 nonfoil side"]);
  });

  test("a proxy put in a filled slot gives your copy back", async () => {
    const { deck, caller, copiesIn } = await setup([{ cardId: "bolt-m10" }]);
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    await caller.deck.setProxies({ deckId: deck.id, cardId: "bolt-m10", proxies: 1 });

    expect(await copiesIn(null)).toEqual(["bolt-m10 nonfoil"]);
  });

  test("deleting the deck frees its copies for other decks", async () => {
    const { deck, newDeck, caller } = await setup([{ cardId: "bolt-m10" }]);
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });
    await caller.deck.softDelete({ deckId: deck.id });

    const { copies } = await caller.deck.addCard({ deckId: (await newDeck("Elves")).id, cardId: "bolt-m10" });

    expect(copies?.used).toEqual(["M10 146 nonfoil"]);
  });
});

describe("picking a copy in the drawer", () => {
  test("Move here takes it from the other deck, keeps its history, and Undo sends it back", async () => {
    const { deck, newDeck, caller, copiesIn } = await setup([{ cardId: "bolt-m10" }]);
    const elves = await newDeck("Elves");
    await caller.deck.addCard({ deckId: elves.id, cardId: "bolt-m10" });
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });
    const { id: copyId } = await prisma.cardCopy.findFirstOrThrow();

    const move = await caller.copies.useCopy({ deckId: deck.id, cardId: "bolt-m10", board: "main", copyId });

    expect(move).toMatchObject({ used: "M10 146 nonfoil", fromDeck: "Elves" });
    expect(await copiesIn(deck.id)).toHaveLength(1);
    const { events } = await caller.copies.history({ copyId });
    expect(events.map((event) => [event.kind, event.deckName])).toEqual([
      ["added", null],
      ["placed", "Elves"],
      ["freed", "Elves"],
      ["placed", "Burn"],
    ]);

    expect(await caller.copies.undoMove({ actionId: move.actionId })).toEqual({ moved: 1 });
    expect(await copiesIn(elves.id)).toEqual(["bolt-m10 nonfoil main"]);
    // A second tap on Undo does nothing.
    expect(await caller.copies.undoMove({ actionId: move.actionId })).toEqual({ moved: 0 });
  });

  test("the drawer gets each copy's own picture and its price in that finish", async () => {
    const { deck, caller } = await setup([{ cardId: "bolt-m10", finish: "foil" }, { cardId: "bolt-m10" }]);
    await prisma.card.update({
      where: { id: "bolt-m10" },
      data: { image_uris: { normal: "https://cards.scryfall.io/normal/bolt.jpg" }, price: { create: { prices: { usd: "1.50", usd_foil: "20.00" } } } },
    });
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

    const card = await caller.copies.card({ deckId: deck.id, cardId: "bolt-m10", board: "main" });

    expect(card.slots).toMatchObject([{ state: "here", copy: { priceCents: 150, image: "https://cards.scryfall.io/normal/bolt.jpg" } }]);
    expect(card.otherCopies).toMatchObject([{ finish: "foil", priceCents: 2000 }]);
  });

  test("swaps one version for another when every slot is filled, and Undo swaps them back", async () => {
    const { deck, newDeck, caller, copiesIn } = await setup([{ cardId: "bolt-m10" }, { cardId: "bolt-a25", finish: "foil" }]);
    const elves = await newDeck("Elves");
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });
    await caller.deck.addCard({ deckId: elves.id, cardId: "bolt-a25" });
    const idOf = async (cardId: string) => (await prisma.cardCopy.findFirstOrThrow({ where: { cardId } })).id;
    const swap = { deckId: deck.id, cardId: "bolt-m10", board: "main" as const, copyId: await idOf("bolt-a25") };

    // Only a copy that's really in this card's slot can be swapped out.
    await expect(caller.copies.useCopy({ ...swap, replaceId: swap.copyId })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const move = await caller.copies.useCopy({ ...swap, replaceId: await idOf("bolt-m10") });

    expect(move).toMatchObject({ used: "A25 141 foil", fromDeck: "Elves", replaced: "M10 146 nonfoil" });
    expect(await copiesIn(deck.id)).toEqual(["bolt-a25 foil main"]);
    expect(await copiesIn(null)).toEqual(["bolt-m10 nonfoil"]);

    expect(await caller.copies.undoMove({ actionId: move.actionId })).toEqual({ moved: 2 });
    expect(await copiesIn(deck.id)).toEqual(["bolt-m10 nonfoil main"]);
    expect(await copiesIn(elves.id)).toEqual(["bolt-a25 foil main"]);
  });

  test("won't overfill a card, use another card's copy, or touch someone else's", async () => {
    const { deck, caller } = await setup([{ cardId: "bolt-m10", count: 2 }, { cardId: "ring-cmm" }]);
    await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });
    const freeOf = (cardId: string) => prisma.cardCopy.findFirstOrThrow({ where: { cardId, deckId: null } });
    const pick = (copyId: string) => caller.copies.useCopy({ deckId: deck.id, cardId: "bolt-m10", board: "main", copyId });

    await expect(pick((await freeOf("bolt-m10")).id)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(pick((await freeOf("ring-cmm")).id)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const stranger = callerFor((await createUser()).id);
    const copyId = (await freeOf("bolt-m10")).id;
    await expect(
      stranger.copies.useCopy({ deckId: deck.id, cardId: "bolt-m10", board: "main", copyId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

test("with the flag off, decks work as before and no copies are made", async () => {
  process.env[FLAG] = "off";
  const { deck, caller, countIn } = await setup([{ cardId: "bolt-m10" }]);

  const added = await caller.deck.addCard({ deckId: deck.id, cardId: "bolt-m10" });

  expect(added.copies).toBeUndefined();
  expect(await countIn(deck.id, "bolt-m10")).toBe(1);
  expect(await prisma.cardCopy.count()).toBe(0);
  await expect(
    caller.deck.undoStep({ deckId: deck.id, cardId: "bolt-m10", step: "added", actionId: null }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});
