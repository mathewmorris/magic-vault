import { copiesIn, deckToCollectionRows, type DeckToCollectionEntry } from "./toCollection";

const entry = (
  id: string,
  name: string,
  count: number,
  board: DeckToCollectionEntry["board"] = "main",
  extra: Partial<DeckToCollectionEntry> = {},
): DeckToCollectionEntry => ({ card: { id, name, finishes: ["nonfoil", "foil"] }, count, board, ...extra });

const owning = (rows: [cardId: string, key: string, missing: number][]) =>
  new Map(rows.map(([cardId, key, missing]) => [cardId, { key, missing }]));

describe("deckToCollectionRows", () => {
  test("all: every main deck and commander copy, sideboard left out", () => {
    const rows = deckToCollectionRows(
      [entry("sol", "Sol Ring", 1), entry("muldrotha", "Muldrotha", 1, "commander"), entry("duress", "Duress", 2, "side")],
      new Map(),
      "all",
    );

    expect(rows).toStrictEqual([
      { cardId: "muldrotha", name: "Muldrotha", finish: "nonfoil", quantity: 1 },
      { cardId: "sol", name: "Sol Ring", finish: "nonfoil", quantity: 1 },
    ]);
    expect(copiesIn(rows)).toBe(2);
  });

  test("missing: only the copies not owned anywhere", () => {
    const rows = deckToCollectionRows(
      [entry("bolt", "Lightning Bolt", 4), entry("sol", "Sol Ring", 1)],
      owning([
        ["bolt", "oracle:bolt", 3],
        ["sol", "oracle:sol", 0],
      ]),
      "missing",
    );

    expect(rows).toStrictEqual([{ cardId: "bolt", name: "Lightning Bolt", finish: "nonfoil", quantity: 3 }]);
  });

  test("missing: one shared count across printings, first printing first", () => {
    const rows = deckToCollectionRows(
      [entry("bolt-m10", "Lightning Bolt", 2), entry("bolt-a25", "Lightning Bolt", 2)],
      owning([
        ["bolt-m10", "oracle:bolt", 3],
        ["bolt-a25", "oracle:bolt", 3],
      ]),
      "missing",
    );

    expect(rows).toStrictEqual([
      { cardId: "bolt-m10", name: "Lightning Bolt", finish: "nonfoil", quantity: 2 },
      { cardId: "bolt-a25", name: "Lightning Bolt", finish: "nonfoil", quantity: 1 },
    ]);
  });

  test("missing: skips cards with no ownership entry yet", () => {
    expect(deckToCollectionRows([entry("bolt", "Lightning Bolt", 1)], new Map(), "missing")).toStrictEqual([]);
  });

  test("keeps the deck's foil mark when the card comes in foil", () => {
    const rows = deckToCollectionRows([entry("sol", "Sol Ring", 1, "main", { finish: "foil" })], new Map(), "all");
    expect(rows[0]?.finish).toBe("foil");
  });

  test("falls back to the card's usual finish when it doesn't come in the marked one", () => {
    const rows = deckToCollectionRows(
      [entry("promo", "Promo", 1, "main", { card: { id: "promo", name: "Promo", finishes: ["foil"] }, finish: "nonfoil" })],
      new Map(),
      "all",
    );
    expect(rows[0]?.finish).toBe("foil");
  });

  test("folds the same printing on two boards into one row", () => {
    const rows = deckToCollectionRows(
      [entry("x", "Card X", 1, "commander"), entry("x", "Card X", 2, "main")],
      new Map(),
      "all",
    );
    expect(rows).toStrictEqual([{ cardId: "x", name: "Card X", finish: "nonfoil", quantity: 3 }]);
  });
});
