import { callerFor, createCollection, createUser, prisma } from "~/test/integration/helpers";

// The decks list procedures against a real Postgres database.
const addCard = async (id: string, data: { oracle_id?: string; usd?: string; colors?: string[]; legal?: boolean } = {}) => {
  await prisma.card.create({
    data: {
      id,
      name: id,
      scryfall_uri: `https://scryfall.com/card/${id}`,
      image_status: "highres_scan",
      layout: "normal",
      oracle_id: data.oracle_id ?? null,
      image_uris: { art_crop: `https://cards.scryfall.io/art_crop/${id}.jpg` },
      color_identity: data.colors ?? [],
      legalities: { commander: data.legal === false ? "banned" : "legal" },
      finishes: ["nonfoil"],
      artist: `${id} artist`,
    },
  });
  if (data.usd) {
    await prisma.cardPrice.create({ data: { cardId: id, prices: { usd: data.usd } } });
  }
};

const createDeck = (userId: string, data: { name?: string; format?: string; deletedAt?: Date } = {}) =>
  prisma.deck.create({ data: { name: data.name ?? "Test deck", format: data.format ?? "commander", deletedAt: data.deletedAt ?? null, userId } });

describe("deck list procedures (integration)", () => {
  describe("summaries", () => {
    test("sums count, value, colors, cover, problems and ownership per live deck", async () => {
      const me = await createUser();
      await addCard("atraxa", { colors: ["W", "U", "B", "G"], usd: "5.00" });
      await addCard("sol-ring", { oracle_id: "sol", usd: "1.50" });
      await addCard("sol-ring-alt", { oracle_id: "sol" });
      await addCard("bolt", { colors: ["R"], usd: "0.50" });
      const deck = await createDeck(me.id);
      await prisma.cardsOnDecks.createMany({
        data: [
          { deckId: deck.id, cardId: "atraxa", board: "commander", count: 1 },
          { deckId: deck.id, cardId: "sol-ring", board: "main", count: 1 },
          { deckId: deck.id, cardId: "bolt", board: "side", count: 4 },
        ],
      });
      // Owns a different printing of Sol Ring.
      const collection = await createCollection(me.id);
      await prisma.cardsOnCollections.create({ data: { collectionId: collection.id, cardId: "sol-ring-alt", count: 1 } });
      const empty = await createDeck(me.id, { name: "Empty", format: "modern" });
      await createDeck(me.id, { name: "Deleted", deletedAt: new Date() });
      const someoneElse = await createUser();
      await createDeck(someoneElse.id);

      const summaries = await callerFor(me.id).deck.summaries();

      expect(Object.keys(summaries).sort()).toEqual([deck.id, empty.id].sort());
      expect(summaries[deck.id]).toEqual({
        cardCount: 2,
        totalCents: 650,
        unpriced: 0,
        colors: ["W", "U", "B", "G"],
        cover: { art: "https://cards.scryfall.io/art_crop/atraxa.jpg", name: "atraxa", artist: "atraxa artist" },
        // Only 2 of the 100 cards. Sol Ring is colorless, so it fits Atraxa.
        problemCount: 1,
        owned: 1,
        needed: 2,
      });
      expect(summaries[empty.id]).toMatchObject({ cardCount: 0, totalCents: 0, cover: null, owned: 0, needed: 0 });
    });
  });

  describe("deleted, recover and destroy", () => {
    test("lists only the caller's deleted decks, newest deletion first", async () => {
      const me = await createUser();
      await createDeck(me.id, { name: "Live" });
      const older = await createDeck(me.id, { name: "Older", deletedAt: new Date("2026-01-01") });
      const newer = await createDeck(me.id, { name: "Newer", deletedAt: new Date("2026-02-01") });
      await addCard("bolt", { colors: ["R"] });
      await prisma.cardsOnDecks.create({ data: { deckId: newer.id, cardId: "bolt", count: 3 } });
      const someoneElse = await createUser();
      await createDeck(someoneElse.id, { deletedAt: new Date() });

      const deleted = await callerFor(me.id).deck.deleted();

      expect(deleted.map((deck) => deck.id)).toEqual([newer.id, older.id]);
      expect(deleted[0]).toMatchObject({ cardCount: 3, colors: ["R"], cover: { name: "bolt" } });
    });

    test("recover brings a deck back to the list", async () => {
      const me = await createUser();
      const deck = await createDeck(me.id, { deletedAt: new Date() });

      await callerFor(me.id).deck.recover({ deckId: deck.id });

      const all = await callerFor(me.id).deck.getAll();
      expect(all.map((d) => d.id)).toEqual([deck.id]);
    });

    test("destroy removes a deleted deck and its cards for good", async () => {
      const me = await createUser();
      await addCard("bolt");
      const deck = await createDeck(me.id, { deletedAt: new Date() });
      await prisma.cardsOnDecks.create({ data: { deckId: deck.id, cardId: "bolt", count: 1 } });

      await callerFor(me.id).deck.destroy({ deckId: deck.id });

      expect(await prisma.deck.findUnique({ where: { id: deck.id } })).toBeNull();
      expect(await prisma.cardsOnDecks.count({ where: { deckId: deck.id } })).toBe(0);
    });

    test("destroy refuses a deck that isn't deleted", async () => {
      const me = await createUser();
      const deck = await createDeck(me.id);

      await expect(callerFor(me.id).deck.destroy({ deckId: deck.id })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await prisma.deck.findUnique({ where: { id: deck.id } })).not.toBeNull();
    });

    test("someone else's deck can't be recovered or destroyed", async () => {
      const owner = await createUser();
      const intruder = await createUser();
      const deck = await createDeck(owner.id, { deletedAt: new Date() });

      await expect(callerFor(intruder.id).deck.recover({ deckId: deck.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(callerFor(intruder.id).deck.destroy({ deckId: deck.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });
});
