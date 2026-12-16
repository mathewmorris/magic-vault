import {
  computeOwnership,
  copiesCaveat,
  copiesInOtherDecks,
  entryProxies,
  formatMissingList,
  ownedOtherPrinting,
  ownershipKey,
  printingLabel,
} from "./ownership";

const deckCard = (id: string, name: string, oracle_id: string | null) => ({ id, name, oracle_id });

describe("computeOwnership", () => {
  test("counts owned copies of any printing, across collections", () => {
    const result = computeOwnership(
      [{ cardId: "bolt-m10", count: 4 }],
      [deckCard("bolt-m10", "Lightning Bolt", "bolt")],
      [
        { cardId: "bolt-m10", count: 1 },
        { cardId: "bolt-a25", count: 2 },
      ],
      [
        { id: "bolt-m10", oracle_id: "bolt" },
        { id: "bolt-a25", oracle_id: "bolt" },
      ],
    );

    expect(result).toStrictEqual({
      cards: [
        {
          key: "oracle:bolt",
          name: "Lightning Bolt",
          cardIds: ["bolt-m10"],
          needed: 4,
          owned: 3,
          missing: 1,
          proxies: 0,
          otherDecks: [],
          inBuiltDecks: 0,
          otherPrintings: [{ cardId: "bolt-a25", count: 2, set: null, setName: null, collectorNumber: null }],
          ownedByPrinting: { "bolt-m10": 1 },
        },
      ],
      totals: { needed: 4, owned: 3, missing: 1, proxies: 0, inOtherDecks: 0 },
    });
  });

  test("adds up the same card across boards and printings in the deck", () => {
    const result = computeOwnership(
      [
        { cardId: "bolt-m10", count: 2 },
        { cardId: "bolt-a25", count: 1 },
        { cardId: "bolt-m10", count: 1 },
      ],
      [deckCard("bolt-m10", "Lightning Bolt", "bolt"), deckCard("bolt-a25", "Lightning Bolt", "bolt")],
      [{ cardId: "bolt-a25", count: 1 }],
      [{ id: "bolt-a25", oracle_id: "bolt" }],
    );

    expect(result.cards).toStrictEqual([
      { key: "oracle:bolt", name: "Lightning Bolt", cardIds: ["bolt-m10", "bolt-a25"], needed: 4, owned: 1, missing: 3, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
    ]);
  });

  test("sideboard copies get an entry but don't add to what the deck needs", () => {
    const result = computeOwnership(
      [
        { cardId: "bolt", count: 4, board: "main" },
        { cardId: "bolt", count: 2, board: "side" },
        { cardId: "smash", count: 3, board: "side" },
      ],
      [deckCard("bolt", "Lightning Bolt", "bolt-o"), deckCard("smash", "Smash to Smithereens", "smash-o")],
      [{ cardId: "smash", count: 1 }],
      [{ id: "smash", oracle_id: "smash-o" }],
    );

    expect(result.cards).toStrictEqual([
      { key: "oracle:bolt-o", name: "Lightning Bolt", cardIds: ["bolt"], needed: 4, owned: 0, missing: 4, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
      { key: "oracle:smash-o", name: "Smash to Smithereens", cardIds: ["smash"], needed: 0, owned: 1, missing: 0, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
    ]);
    expect(result.totals).toStrictEqual({ needed: 4, owned: 0, missing: 4, proxies: 0, inOtherDecks: 0 });
  });

  test("owning more than needed covers the card but doesn't inflate the total", () => {
    const result = computeOwnership(
      [
        { cardId: "ring", count: 1 },
        { cardId: "crypt", count: 1 },
      ],
      [deckCard("ring", "Sol Ring", "sol"), deckCard("crypt", "Mana Crypt", "crypt-o")],
      [{ cardId: "ring", count: 7 }],
      [{ id: "ring", oracle_id: "sol" }],
    );

    expect(result.cards.map(({ name, owned, missing }) => ({ name, owned, missing }))).toStrictEqual([
      { name: "Sol Ring", owned: 7, missing: 0 },
      { name: "Mana Crypt", owned: 0, missing: 1 },
    ]);
    expect(result.totals).toStrictEqual({ needed: 2, owned: 1, missing: 1, proxies: 0, inOtherDecks: 0 });
  });

  test("falls back to the card id when a card has no oracle_id", () => {
    const result = computeOwnership(
      [{ cardId: "old", count: 2 }],
      [deckCard("old", "Old Card", null)],
      [
        { cardId: "old", count: 1 },
        // A different printing can't be matched without an oracle_id.
        { cardId: "other", count: 5 },
      ],
      [
        { id: "old", oracle_id: null },
        { id: "other", oracle_id: null },
      ],
    );

    expect(result.cards).toStrictEqual([
      { key: "card:old", name: "Old Card", cardIds: ["old"], needed: 2, owned: 1, missing: 1, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
    ]);
  });

  test("ignores collection cards that aren't in the deck and entries with no card row", () => {
    const result = computeOwnership(
      [
        { cardId: "ring", count: 1 },
        { cardId: "gone", count: 3 },
      ],
      [deckCard("ring", "Sol Ring", "sol")],
      [
        { cardId: "elf", count: 4 },
        { cardId: "unknown", count: 2 },
      ],
      [{ id: "elf", oracle_id: "llanowar" }],
    );

    expect(result).toStrictEqual({
      cards: [{ key: "oracle:sol", name: "Sol Ring", cardIds: ["ring"], needed: 1, owned: 0, missing: 1, proxies: 0, otherDecks: [], inBuiltDecks: 0 }],
      totals: { needed: 1, owned: 0, missing: 1, proxies: 0, inOtherDecks: 0 },
    });
  });

  test("an empty deck needs nothing", () => {
    expect(computeOwnership([], [], [], [])).toStrictEqual({
      cards: [],
      totals: { needed: 0, owned: 0, missing: 0, proxies: 0, inOtherDecks: 0 },
    });
  });
});

describe("ownershipKey", () => {
  test("prefers the oracle_id", () => {
    expect(ownershipKey({ id: "a", oracle_id: "o" })).toBe("oracle:o");
    expect(ownershipKey({ id: "a", oracle_id: null })).toBe("card:a");
  });
});

describe("formatMissingList", () => {
  test("lists missing cards one per line with how many are missing", () => {
    expect(
      formatMissingList([
        { name: "Sol Ring", missing: 1 },
        { name: "Forest", missing: 0 },
        { name: "Lightning Bolt", missing: 3 },
      ])
    ).toBe("1 Sol Ring\n3 Lightning Bolt");
  });

  test("is empty when nothing is missing", () => {
    expect(formatMissingList([{ name: "Forest", missing: 0 }])).toBe("");
  });
});

describe("proxies and other decks", () => {
  test("proxies cover a card without an owned copy, and count as owned in the totals", () => {
    const result = computeOwnership(
      [
        { cardId: "crypt", count: 1, proxies: 1 },
        { cardId: "bolt", count: 4, proxies: 1 },
        { cardId: "bolt", count: 2, board: "side", proxies: 2 },
      ],
      [deckCard("crypt", "Mana Crypt", "crypt-o"), deckCard("bolt", "Lightning Bolt", "bolt-o")],
      [{ cardId: "bolt", count: 2 }],
      [{ id: "bolt", oracle_id: "bolt-o" }],
    );

    expect(result.cards.map(({ name, proxies, owned, missing }) => ({ name, proxies, owned, missing }))).toStrictEqual([
      { name: "Mana Crypt", proxies: 1, owned: 0, missing: 0 },
      // 4 needed: 1 proxy, 2 owned, 1 to get. Sideboard proxies don't count.
      { name: "Lightning Bolt", proxies: 1, owned: 2, missing: 1 },
    ]);
    expect(result.totals).toStrictEqual({ needed: 5, owned: 4, missing: 1, proxies: 2, inOtherDecks: 0 });
  });

  test("lists the other decks holding an owned card, built first, and counts copies sitting in built ones", () => {
    const result = computeOwnership(
      [{ cardId: "ring-c21", count: 1 }],
      [deckCard("ring-c21", "Sol Ring", "sol")],
      [{ cardId: "ring-c21", count: 1 }],
      [
        { id: "ring-c21", oracle_id: "sol" },
        { id: "ring-lea", oracle_id: "sol" },
      ],
      [
        { deckId: "brew", name: "Brew", built: false, cardId: "ring-lea", count: 1 },
        { deckId: "elves", name: "Elves", built: true, cardId: "ring-c21", count: 1 },
        // A proxy in a built deck doesn't take a real copy.
        { deckId: "goblins", name: "Goblins", built: true, cardId: "ring-lea", count: 1, proxies: 1 },
      ],
    );

    expect(result.cards[0]?.otherDecks).toStrictEqual([
      { deckId: "elves", name: "Elves", built: true, count: 1 },
      { deckId: "brew", name: "Brew", built: false, count: 1 },
    ]);
    expect(result.cards[0]?.inBuiltDecks).toBe(1);
    // You own 1 and it's in Elves.
    expect(result.totals).toStrictEqual({ needed: 1, owned: 1, missing: 0, proxies: 0, inOtherDecks: 1 });
  });

  test("other decks aren't listed for a card you don't own", () => {
    const result = computeOwnership(
      [{ cardId: "ring", count: 1 }],
      [deckCard("ring", "Sol Ring", "sol")],
      [],
      [{ id: "ring", oracle_id: "sol" }],
      [{ deckId: "elves", name: "Elves", built: true, cardId: "ring", count: 1 }],
    );

    expect(result.cards[0]?.otherDecks).toStrictEqual([]);
    expect(result.totals.inOtherDecks).toBe(0);
  });
});

describe("entryProxies", () => {
  test("keeps proxies between 0 and the entry's count", () => {
    expect(entryProxies({ count: 2 })).toBe(0);
    expect(entryProxies({ count: 2, proxies: 1 })).toBe(1);
    expect(entryProxies({ count: 2, proxies: 5 })).toBe(2);
    expect(entryProxies({ count: 2, proxies: -1 })).toBe(0);
  });
});

describe("copiesInOtherDecks", () => {
  const entry = { needed: 2, proxies: 0, owned: 3, inBuiltDecks: 0 };

  test("nothing when your spare copies cover the deck", () => {
    expect(copiesInOtherDecks({ ...entry, inBuiltDecks: 1 })).toBe(0);
  });

  test("the copies the deck counts on that sit in other built decks", () => {
    expect(copiesInOtherDecks({ ...entry, inBuiltDecks: 2 })).toBe(1);
    expect(copiesInOtherDecks({ ...entry, inBuiltDecks: 3 })).toBe(2);
  });

  test("proxies need no copy", () => {
    expect(copiesInOtherDecks({ ...entry, proxies: 2, inBuiltDecks: 3 })).toBe(0);
  });

  test("works for one row's count and proxies", () => {
    expect(copiesInOtherDecks({ ...entry, inBuiltDecks: 3 }, 1, 0)).toBe(1);
  });
});

describe("copiesCaveat", () => {
  test("says what part of the owned count is proxies or sitting in another deck", () => {
    expect(copiesCaveat(0, 0)).toBe("");
    expect(copiesCaveat(1, 0)).toBe("but 1 is a proxy");
    expect(copiesCaveat(0, 3)).toBe("but 3 are in another deck");
    expect(copiesCaveat(50, 1)).toBe("but 50 are proxies and 1 is in another deck");
  });
});

describe("other printings you own (Mat, PR 172)", () => {
  const printed = (id: string, set: string, set_name: string, collector_number: string) => ({
    id,
    oracle_id: "bolt",
    set,
    set_name,
    collector_number,
  });

  test("lists printings the deck doesn't use, most copies first", () => {
    // Arrange
    const deck = [{ cardId: "bolt-m10", count: 2 }];

    // Act
    const [bolt] = computeOwnership(
      deck,
      [deckCard("bolt-m10", "Lightning Bolt", "bolt")],
      [
        { cardId: "bolt-a25", count: 1 },
        { cardId: "bolt-2x2", count: 2 },
      ],
      [printed("bolt-a25", "a25", "Masters 25", "141"), printed("bolt-2x2", "2x2", "Double Masters 2022", "117")],
    ).cards;

    // Assert
    expect(bolt?.owned).toBe(3);
    expect(bolt?.missing).toBe(0);
    expect(bolt?.otherPrintings?.map((p) => p.cardId)).toStrictEqual(["bolt-2x2", "bolt-a25"]);
    expect(bolt?.ownedByPrinting).toStrictEqual({});
  });

  test("leaves the fields off when you only own the deck's own printing", () => {
    const [bolt] = computeOwnership(
      [{ cardId: "bolt-m10", count: 1 }],
      [deckCard("bolt-m10", "Lightning Bolt", "bolt")],
      [{ cardId: "bolt-m10", count: 1 }],
      [{ id: "bolt-m10", oracle_id: "bolt" }],
    ).cards;

    expect(bolt).not.toHaveProperty("otherPrintings");
    expect(bolt).not.toHaveProperty("ownedByPrinting");
  });

  test("offers a switch only when the row's own printing falls short", () => {
    const entry = {
      otherPrintings: [{ cardId: "bolt-a25", count: 2, set: "a25", setName: "Masters 25", collectorNumber: "141" }],
      ownedByPrinting: { "bolt-m10": 1 },
    };

    expect(ownedOtherPrinting(entry, "bolt-m10", 2)?.cardId).toBe("bolt-a25");
    expect(ownedOtherPrinting(entry, "bolt-m10", 1)).toBeUndefined();
    expect(ownedOtherPrinting(entry, "bolt-m10", 0)).toBeUndefined();
    expect(ownedOtherPrinting({}, "bolt-m10", 2)).toBeUndefined();
  });

  test("names a printing by set and number", () => {
    expect(printingLabel({ set: "a25", setName: "Masters 25", collectorNumber: "141" })).toBe("Masters 25 (A25) #141");
    expect(printingLabel({ set: "a25", setName: null, collectorNumber: null })).toBe("A25");
    expect(printingLabel({ set: null, setName: null, collectorNumber: null })).toBe("another set");
  });
});
