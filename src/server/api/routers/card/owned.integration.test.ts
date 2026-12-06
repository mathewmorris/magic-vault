import { callerFor, createCollection, createUser, prisma } from "~/test/integration/helpers";

// The real card.owned against a real Postgres: other printings found by
// oracle_id, deleted collections and decks and other users left out.
describe("card.owned (integration)", () => {
  const addCard = (id: string, oracleId: string | null) =>
    prisma.card.create({
      data: {
        id,
        name: id,
        scryfall_uri: `https://scryfall.com/card/${id}`,
        image_status: "highres_scan",
        layout: "normal",
        oracle_id: oracleId,
      },
    });

  test("counts this printing, other printings, and the decks it's in", async () => {
    const me = await createUser();
    const someoneElse = await createUser();
    await addCard("bolt-a25", "bolt");
    await addCard("bolt-lea", "bolt");
    await addCard("ring", "ring");

    const binder = await createCollection(me.id, { name: "Trade binder" });
    const elves = await createCollection(me.id, { name: "Elves" });
    const gone = await createCollection(me.id, { name: "Gone", deletedAt: new Date() });
    const theirs = await createCollection(someoneElse.id, { name: "Theirs" });
    await prisma.cardsOnCollections.createMany({
      data: [
        { collectionId: binder.id, cardId: "bolt-a25", count: 2 },
        { collectionId: binder.id, cardId: "bolt-a25", finish: "foil", count: 1 },
        { collectionId: elves.id, cardId: "bolt-lea", count: 1 },
        { collectionId: binder.id, cardId: "ring", count: 5 },
        { collectionId: gone.id, cardId: "bolt-a25", count: 9 },
        { collectionId: theirs.id, cardId: "bolt-a25", count: 9 },
      ],
    });

    const burn = await prisma.deck.create({ data: { name: "Burn", userId: me.id } });
    const oldDeck = await prisma.deck.create({ data: { name: "Old", userId: me.id, deletedAt: new Date() } });
    await prisma.cardsOnDecks.createMany({
      data: [
        { deckId: burn.id, cardId: "bolt-lea", count: 3 },
        { deckId: burn.id, cardId: "bolt-a25", board: "side", count: 1 },
        { deckId: oldDeck.id, cardId: "bolt-a25", count: 4 },
      ],
    });

    const result = await callerFor(me.id).card.owned({ cardIds: ["bolt-a25", "ring"] });

    expect(result["bolt-a25"]).toStrictEqual({
      thisPrinting: 3,
      anyPrinting: 4,
      inCollections: [
        { collectionId: binder.id, name: "Trade binder", count: 3, thisPrinting: 3 },
        { collectionId: elves.id, name: "Elves", count: 1, thisPrinting: 0 },
      ],
      inDecks: [{ deckId: burn.id, name: "Burn", built: false, count: 4, thisPrinting: 1 }],
    });
    expect(result.ring).toMatchObject({ thisPrinting: 5, anyPrinting: 5, inDecks: [] });
  });

  test("an unknown card id comes back as none owned", async () => {
    const me = await createUser();

    const result = await callerFor(me.id).card.owned({ cardIds: ["not-a-card"] });

    expect(result).toStrictEqual({
      "not-a-card": { thisPrinting: 0, anyPrinting: 0, inCollections: [], inDecks: [] },
    });
  });
});
