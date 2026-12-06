import { callerFor, createUser, prisma } from "~/test/integration/helpers";

// The deck import's upsert is raw SQL, so these run it against a real
// Postgres database to prove it inserts, adds on, caps and replaces.
describe("deck import (integration)", () => {
  const addCards = async () => {
    await prisma.card.createMany({
      data: [
        { id: "ring-promo", name: "Sol Ring", set: "pf25", collector_number: "1", lang: "en", released_at: "2025-01-01" },
        { id: "ring-cmm", name: "Sol Ring", set: "cmm", collector_number: "410", lang: "en", released_at: "2023-08-04" },
        { id: "duress", name: "Duress", set: "m21", collector_number: "96", lang: "en", released_at: "2020-07-03" },
      ].map((card) => ({
        ...card,
        scryfall_uri: `https://scryfall.com/card/${card.id}`,
        image_status: "highres_scan",
        layout: "normal",
      })),
    });
    await prisma.cardPrice.createMany({
      data: [
        { cardId: "ring-promo", prices: { usd: "70.00" } },
        { cardId: "ring-cmm", prices: { usd: "1.25" } },
      ],
    });
  };

  const entriesOf = (deckId: string) =>
    prisma.cardsOnDecks.findMany({
      where: { deckId },
      orderBy: [{ createdAt: "asc" }, { cardId: "asc" }],
      select: { cardId: true, board: true, count: true },
    });

  test("adds a list onto the right boards, picking the cheap printing, then adds on and caps", async () => {
    // Arrange
    const me = await createUser();
    await addCards();
    const deck = await callerFor(me.id).deck.create({ name: "Import test", format: "modern" });

    // Act
    const first = await callerFor(me.id).deck.applyImport({
      deckId: deck.id,
      text: "Deck\n1 Sol Ring\n\nSideboard\n2 Duress\n",
      mode: "add",
    });
    const second = await callerFor(me.id).deck.applyImport({
      deckId: deck.id,
      text: "260 Sol Ring\n",
      mode: "add",
    });

    // Assert
    expect(first).toEqual({ entries: 2, cards: 3 });
    expect(second).toEqual({ entries: 1, cards: 250 });
    await expect(entriesOf(deck.id)).resolves.toEqual([
      { cardId: "ring-cmm", board: "main", count: 250 },
      { cardId: "duress", board: "side", count: 2 },
    ]);
  });

  test("a Commander deck leaves sideboard lines out", async () => {
    const me = await createUser();
    await addCards();
    const deck = await callerFor(me.id).deck.create({ name: "No sideboard test", format: "commander" });

    const result = await callerFor(me.id).deck.applyImport({
      deckId: deck.id,
      text: "Deck\n1 Sol Ring\n\nSideboard\n2 Duress\n",
      mode: "add",
    });

    expect(result).toEqual({ entries: 1, cards: 1 });
    await expect(entriesOf(deck.id)).resolves.toEqual([{ cardId: "ring-cmm", board: "main", count: 1 }]);
  });

  test("replace empties the deck first", async () => {
    const me = await createUser();
    await addCards();
    const deck = await callerFor(me.id).deck.create({ name: "Replace test" });
    await callerFor(me.id).deck.applyImport({ deckId: deck.id, text: "4 Duress", mode: "add" });

    await callerFor(me.id).deck.applyImport({ deckId: deck.id, text: "Commander\n1 Sol Ring (PF25) 1", mode: "replace" });

    await expect(entriesOf(deck.id)).resolves.toEqual([{ cardId: "ring-promo", board: "commander", count: 1 }]);
  });

  test("exports what was imported", async () => {
    const me = await createUser();
    await addCards();
    const deck = await callerFor(me.id).deck.create({ name: "Export test", format: "modern" });
    await callerFor(me.id).deck.applyImport({ deckId: deck.id, text: "1 Sol Ring\n\n2 Duress", mode: "add" });

    await expect(callerFor(me.id).deck.exportList({ deckId: deck.id, format: "arena" })).resolves.toBe(
      "Deck\n1 Sol Ring (CMM) 410\n\nSideboard\n2 Duress (M21) 96\n",
    );
  });

  test("won't import into someone else's deck", async () => {
    const owner = await createUser();
    const intruder = await createUser();
    await addCards();
    const deck = await callerFor(owner.id).deck.create({ name: "Not yours" });

    await expect(
      callerFor(intruder.id).deck.applyImport({ deckId: deck.id, text: "1 Duress", mode: "add" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(entriesOf(deck.id)).resolves.toEqual([]);
  });
});
