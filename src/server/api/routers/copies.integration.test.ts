import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";

import { callerFor, createCollection, createUser, prisma } from "~/test/integration/helpers";

// Real copies (issue 206, step 1) against a real Postgres database.
const FLAG = "NEXT_PUBLIC_FEATURE_COPY_TRACKING";
const original = process.env[FLAG];
beforeEach(() => {
  process.env[FLAG] = "on";
});
afterEach(() => {
  if (original === undefined) delete process.env[FLAG];
  else process.env[FLAG] = original;
});

const addCard = (id: string, oracle: string) =>
  prisma.card.create({
    data: {
      id,
      name: `Card ${oracle}`,
      scryfall_uri: `https://scryfall.com/card/${id}`,
      image_status: "highres_scan",
      layout: "normal",
      oracle_id: oracle,
      finishes: ["nonfoil", "foil"],
    },
  });

describe("copies procedures (integration)", () => {
  test("sync makes one copy per count, then keeps them in step", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-m10", count: 3 } });
    const caller = callerFor(me.id);

    expect(await caller.copies.sync()).toEqual({ created: 3, retired: 0, live: 3 });
    expect(await caller.copies.summary()).toEqual({ copies: 3, placed: 0, free: 3, counts: 3, inStep: true });
    // Running it again changes nothing.
    expect(await caller.copies.sync()).toEqual({ created: 0, retired: 0, live: 3 });

    // The count goes down: one copy leaves, and keeps its history.
    await prisma.cardsOnCollections.update({
      where: { collectionId_cardId_finish: { collectionId: binder.id, cardId: "bolt-m10", finish: "nonfoil" } },
      data: { count: 2 },
    });
    expect(await caller.copies.sync()).toEqual({ created: 0, retired: 1, live: 2 });
    const left = await prisma.cardCopy.findFirstOrThrow({ where: { userId: me.id, leftAt: { not: null } } });
    const history = await caller.copies.history({ copyId: left.id });
    expect(history.events.map((event) => event.kind)).toEqual(["added", "removed"]);
  });

  test("two syncs at once never double the copies", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-m10", count: 3 } });

    const results = await Promise.all([callerFor(me.id).copies.sync(), callerFor(me.id).copies.sync()]);

    // One sync makes the 3 copies; the other waits for it and finds nothing to do.
    expect(results.map((result) => result.created).sort()).toEqual([0, 3]);
    expect(await prisma.cardCopy.count({ where: { userId: me.id, leftAt: null } })).toBe(3);
    expect(await prisma.copyEvent.count({ where: { userId: me.id } })).toBe(3);
  });

  test("a copy leaving a deck gets a freed event with the deck's name", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-m10", count: 1 } });
    const deck = await prisma.deck.create({ data: { name: "Burn", userId: me.id } });
    const caller = callerFor(me.id);
    await caller.copies.sync();
    const copy = await prisma.cardCopy.findFirstOrThrow({ where: { userId: me.id } });
    await prisma.cardCopy.update({ where: { id: copy.id }, data: { deckId: deck.id, board: "main" } });

    await prisma.cardsOnCollections.deleteMany({ where: { collectionId: binder.id } });
    await caller.copies.sync();

    const history = await caller.copies.history({ copyId: copy.id });
    expect(history.copy.deckId).toBeNull();
    expect(history.events.map((event) => [event.kind, event.deckName])).toEqual([
      ["added", null],
      ["freed", "Burn"],
      ["removed", null],
    ]);
  });

  test("copies in a deleted collection are left alone", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-m10", count: 2 } });
    const caller = callerFor(me.id);
    await caller.copies.sync();
    await prisma.collection.update({ where: { id: binder.id }, data: { deletedAt: new Date() } });

    expect(await caller.copies.sync()).toEqual({ created: 0, retired: 0, live: 0 });
    expect(await prisma.cardCopy.count({ where: { userId: me.id, leftAt: null } })).toBe(2);
  });

  test("proposal puts free copies in built decks first, any version, and moves nothing", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    await addCard("bolt-a25", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-a25", count: 1 } });
    const planning = await prisma.deck.create({ data: { name: "Planning", userId: me.id } });
    const built = await prisma.deck.create({ data: { name: "Built", userId: me.id, built: true } });
    await prisma.cardsOnDecks.createMany({
      data: [
        { deckId: planning.id, cardId: "bolt-m10", board: "main", count: 1 },
        { deckId: built.id, cardId: "bolt-m10", board: "main", count: 1 },
      ],
    });
    const caller = callerFor(me.id);
    await caller.copies.sync();

    const proposal = await caller.copies.proposal();

    expect(proposal.placements).toEqual([
      expect.objectContaining({ deckId: built.id, cardId: "bolt-m10", copyCardId: "bolt-a25", otherVersion: true }),
    ]);
    expect(proposal.decks.find((d) => d.deckId === planning.id)).toMatchObject({ filled: 0, missing: 1 });
    expect(proposal.cardNames["bolt-a25"]).toBe("Card bolt");
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: { not: null } } })).toBe(0);
  });

  test("card shows each slot of a deck card, your other copies and their history", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    await addCard("bolt-a25", "bolt");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-a25", count: 2 } });
    const built = await prisma.deck.create({ data: { name: "Burn", userId: me.id, built: true } });
    const planning = await prisma.deck.create({ data: { name: "Planning", userId: me.id } });
    await prisma.cardsOnDecks.createMany({
      data: [
        { deckId: built.id, cardId: "bolt-m10", board: "main", count: 1 },
        { deckId: planning.id, cardId: "bolt-m10", board: "main", count: 4, proxies: 1 },
      ],
    });
    const caller = callerFor(me.id);
    await caller.copies.sync();

    const card = await caller.copies.card({ deckId: planning.id, cardId: "bolt-m10", board: "main" });

    // Burn is built, so its copy goes there first; Planning gets the other.
    expect(card.slots.map((slot) => slot.state)).toEqual(["proxy", "proposed", "elsewhere", "missing"]);
    expect(card.slots[2]).toMatchObject({ deckName: "Burn", proposed: true });
    expect(card.slots[1]).toMatchObject({ copy: { cardId: "bolt-a25", setCode: null, collectionName: "Binder" } });
    expect(card.counts).toEqual({ here: 0, proposed: 1, proxy: 1, elsewhere: 1, missing: 1 });
    expect(card.otherCopies).toEqual([]);
    expect(card.history.map((line) => line.kind)).toEqual(["added", "added"]);

    // Nothing moved.
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: { not: null } } })).toBe(0);
  });

  test("an exact-printing card only takes that printing, and other decks stay private", async () => {
    const me = await createUser();
    const someoneElse = await createUser();
    await addCard("bolt-m10", "bolt");
    await addCard("bolt-a25", "bolt");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-a25", count: 1 } });
    const deck = await prisma.deck.create({ data: { name: "Exact", userId: me.id } });
    await prisma.cardsOnDecks.create({
      data: { deckId: deck.id, cardId: "bolt-m10", board: "main", count: 1, exactPrinting: true },
    });
    await callerFor(me.id).copies.sync();

    const card = await callerFor(me.id).copies.card({ deckId: deck.id, cardId: "bolt-m10", board: "main" });
    expect(card.slots.map((slot) => slot.state)).toEqual(["missing"]);
    expect(card.otherCopies).toEqual([expect.objectContaining({ cardId: "bolt-a25", where: { kind: "free" } })]);

    await expect(
      callerFor(someoneElse.id).copies.card({ deckId: deck.id, cardId: "bolt-m10", board: "main" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("review, apply and undo placements: Built decks first, nothing taken twice", async () => {
    const me = await createUser();
    await addCard("bolt-m10", "bolt");
    await addCard("bolt-a25", "bolt");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-a25", count: 2 } });
    const burn = await prisma.deck.create({ data: { name: "Burn", userId: me.id, built: true } });
    const planning = await prisma.deck.create({ data: { name: "Planning", userId: me.id } });
    await prisma.cardsOnDecks.createMany({
      data: [
        { deckId: burn.id, cardId: "bolt-m10", board: "main", count: 1 },
        { deckId: planning.id, cardId: "bolt-m10", board: "main", count: 4 },
      ],
    });
    await prisma.card.update({
      where: { id: "bolt-m10" },
      data: {
        image_uris: {
          normal: "https://cards.scryfall.io/normal/bolt.jpg",
          art_crop: "https://cards.scryfall.io/art_crop/bolt.jpg",
        },
      },
    });
    const caller = callerFor(me.id);
    await caller.copies.sync();

    const review = await caller.copies.placements();
    expect(review.placing).toBe(2);
    expect(review.decks.map((deck) => [deck.name, deck.built, deck.placing, deck.missing])).toEqual([
      ["Burn", true, 1, 0],
      ["Planning", false, 1, 3],
    ]);
    expect(review.decks[0]!.lines).toEqual([
      expect.objectContaining({
        cardName: "Card bolt",
        count: 1,
        copies: ["nonfoil"],
        otherVersion: true,
        // The deck card's picture, and where the copy comes from.
        image: "https://cards.scryfall.io/normal/bolt.jpg",
        from: ["Binder"],
      }),
    ]);
    // No commander, so the deck shows the art of the card going in.
    expect(review.decks[0]!.cover).toBe("https://cards.scryfall.io/art_crop/bolt.jpg");

    // Only Burn, as picked.
    const first = await caller.copies.applyPlacements({ deckIds: [burn.id] });
    expect(first).toMatchObject({ placed: 1, decks: [{ deckId: burn.id, name: "Burn", placed: 1 }] });
    const inBurn = await caller.copies.card({ deckId: burn.id, cardId: "bolt-m10", board: "main" });
    expect(inBurn.slots.map((slot) => slot.state)).toEqual(["here"]);
    expect(inBurn.history.map((line) => [line.kind, line.deckName])).toEqual([
      ["placed", "Burn"],
      ["added", null],
      ["added", null],
    ]);

    // Then the rest; nothing is placed twice.
    const second = await caller.copies.applyPlacements({});
    expect(second).toMatchObject({ placed: 1, decks: [{ deckId: planning.id, placed: 1 }] });
    expect(await caller.copies.applyPlacements({})).toEqual({ actionId: null, placed: 0, decks: [] });
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: { not: null } } })).toBe(2);

    // Undo takes back only the second apply.
    expect(await caller.copies.undoPlacements({ actionId: second.actionId! })).toEqual({ freed: 1 });
    expect(await caller.copies.undoPlacements({ actionId: second.actionId! })).toEqual({ freed: 0 });
    const copies = await prisma.cardCopy.findMany({ where: { userId: me.id }, select: { deckId: true } });
    expect(copies.map((copy) => copy.deckId).sort()).toEqual([burn.id, null].sort());
  });

  test("taking a card down in a deck sends the extra copies back to the collection", async () => {
    const me = await createUser();
    await addCard("opt-xln", "opt");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "opt-xln", count: 4 } });
    const blue = await prisma.deck.create({ data: { name: "Blue Power", userId: me.id, built: true } });
    await prisma.cardsOnDecks.create({ data: { deckId: blue.id, cardId: "opt-xln", board: "main", count: 4 } });
    const caller = callerFor(me.id);
    await caller.copies.sync();
    expect(await caller.copies.applyPlacements({})).toMatchObject({ placed: 4 });

    // Mat on PR 215: from 4 down to 1, the 3 he took out showed as still in Blue Power.
    await prisma.cardsOnDecks.update({
      where: { deckId_cardId_board: { deckId: blue.id, cardId: "opt-xln", board: "main" } },
      data: { count: 1 },
    });
    await caller.copies.sync();
    const card = await caller.copies.card({ deckId: blue.id, cardId: "opt-xln", board: "main" });
    expect(card.slots.map((slot) => slot.state)).toEqual(["here"]);
    expect(card.otherCopies.map((copy) => copy.where.kind)).toEqual(["free", "free", "free"]);
    expect(card.history.filter((line) => line.kind === "freed").map((line) => line.deckName)).toEqual([
      "Blue Power",
      "Blue Power",
      "Blue Power",
    ]);
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: blue.id } })).toBe(1);
    // A second sync changes nothing.
    await caller.copies.sync();
    expect(await prisma.copyEvent.count({ where: { userId: me.id, kind: "freed" } })).toBe(3);

    // Out of the deck entirely: the last one comes back too.
    await prisma.cardsOnDecks.deleteMany({ where: { deckId: blue.id } });
    await caller.copies.sync();
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: { not: null } } })).toBe(0);
  });

  test("a deleted deck keeps its copies for when it's recovered", async () => {
    const me = await createUser();
    await addCard("opt-xln", "opt");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "opt-xln", count: 2 } });
    const blue = await prisma.deck.create({ data: { name: "Blue Power", userId: me.id, built: true } });
    await prisma.cardsOnDecks.create({ data: { deckId: blue.id, cardId: "opt-xln", board: "main", count: 2 } });
    const caller = callerFor(me.id);
    await caller.copies.sync();
    await caller.copies.applyPlacements({});
    await prisma.deck.update({ where: { id: blue.id }, data: { deletedAt: new Date() } });
    await prisma.cardsOnDecks.deleteMany({ where: { deckId: blue.id } });
    await caller.copies.sync();
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: blue.id } })).toBe(2);
  });

  test("deck rows count like the drawer: a copy used by the sideboard isn't counted for the main deck", async () => {
    const me = await createUser();
    await addCard("fow-soa", "fow");
    const binder = await createCollection(me.id, { name: "Binder" });
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "fow-soa", count: 2 } });
    const blue = await prisma.deck.create({ data: { name: "Blue Power", userId: me.id, built: true } });
    await prisma.cardsOnDecks.createMany({
      data: [
        { deckId: blue.id, cardId: "fow-soa", board: "main", count: 2 },
        { deckId: blue.id, cardId: "fow-soa", board: "side", count: 1 },
      ],
    });
    const caller = callerFor(me.id);
    await caller.copies.sync();
    // One copy sits in the sideboard, the way Mat's did.
    const [first] = await prisma.cardCopy.findMany({ where: { userId: me.id }, orderBy: { createdAt: "asc" } });
    await prisma.cardCopy.update({ where: { id: first!.id }, data: { deckId: blue.id, board: "side" } });

    const rows = await caller.copies.deckRows({ deckId: blue.id });
    const byBoard = Object.fromEntries(rows.map((row) => [row.board, row]));
    expect(byBoard.main).toMatchObject({ covered: 1, missing: 1 });
    expect(byBoard.side).toMatchObject({ covered: 1, missing: 0 });

    // The drawer says the same, and names the sideboard for the other copy.
    const main = await caller.copies.card({ deckId: blue.id, cardId: "fow-soa", board: "main" });
    expect(main.counts.missing).toBe(byBoard.main!.missing);
    expect(main.otherCopies.map((copy) => copy.where)).toEqual([
      expect.objectContaining({ kind: "deck", deckId: blue.id, board: "side" }),
    ]);
    const side = await caller.copies.card({ deckId: blue.id, cardId: "fow-soa", board: "side" });
    expect(side.counts.missing).toBe(byBoard.side!.missing);
  });

  test("deck rows: someone else's deck shows nothing", async () => {
    const me = await createUser();
    const other = await createUser();
    await addCard("fow-soa", "fow");
    const theirs = await prisma.deck.create({ data: { name: "Theirs", userId: other.id } });
    await prisma.cardsOnDecks.create({ data: { deckId: theirs.id, cardId: "fow-soa", board: "main", count: 1 } });
    expect(await callerFor(me.id).copies.deckRows({ deckId: theirs.id })).toEqual([]);
  });

  test("someone else's undo does nothing to your copies", async () => {
    const me = await createUser();
    const someoneElse = await createUser();
    await addCard("bolt-m10", "bolt");
    const binder = await createCollection(me.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: binder.id, cardId: "bolt-m10", count: 1 } });
    const deck = await prisma.deck.create({ data: { name: "Burn", userId: me.id } });
    await prisma.cardsOnDecks.create({ data: { deckId: deck.id, cardId: "bolt-m10", board: "main", count: 1 } });
    await callerFor(me.id).copies.sync();
    const applied = await callerFor(me.id).copies.applyPlacements({});

    expect(await callerFor(someoneElse.id).copies.undoPlacements({ actionId: applied.actionId! })).toEqual({ freed: 0 });
    expect(await prisma.cardCopy.count({ where: { userId: me.id, deckId: deck.id } })).toBe(1);
  });

  test("off when the flag is off, and you only see your own copies", async () => {
    const me = await createUser();
    const someoneElse = await createUser();
    await addCard("bolt-m10", "bolt");
    const theirs = await createCollection(someoneElse.id);
    await prisma.cardsOnCollections.create({ data: { collectionId: theirs.id, cardId: "bolt-m10", count: 1 } });
    await callerFor(someoneElse.id).copies.sync();
    const theirCopy = await prisma.cardCopy.findFirstOrThrow({ where: { userId: someoneElse.id } });

    await expect(callerFor(me.id).copies.history({ copyId: theirCopy.id })).rejects.toMatchObject({ code: "NOT_FOUND" });

    process.env[FLAG] = "off";
    await expect(callerFor(me.id).copies.sync()).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
