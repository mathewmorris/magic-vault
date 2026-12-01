/**
 * @jest-environment jsdom
 */
import {
  EMPTY_STAGING,
  foilChoice,
  parseStaging,
  readStaging,
  setStagedCommander,
  stageCard,
  stagingKey,
  swapStaged,
  unstageKey,
  unstageLast,
  unstageLatest,
  upsertDeck,
  writeStaging,
  type StagedCard,
  type Staging,
} from "./stagedScans";

function staged(key: string, cardId: string, overrides: Partial<StagedCard> = {}): StagedCard {
  return {
    key,
    cardId,
    name: cardId,
    collectionId: "burn",
    collectionName: "Burn",
    imageUrl: null,
    finish: "nonfoil",
    ...overrides,
  };
}

const withCards = (...cards: StagedCard[]): Staging => ({ cards, decks: [] });

beforeEach(() => window.localStorage.clear());

describe("storage", () => {
  test("a saved list comes back after a refresh", () => {
    // Arrange
    const list: Staging = {
      cards: [staged("a", "elf", { deckKey: "d1", board: "commander" })],
      decks: [{ key: "d1", id: null, name: "Deck run, Dec 1" }],
    };

    // Act
    writeStaging("user-1", list);

    // Assert
    expect(readStaging("user-1")).toEqual(list);
    expect(readStaging("user-2")).toEqual(EMPTY_STAGING);
  });

  test("an empty list clears the saved one", () => {
    writeStaging("user-1", withCards(staged("a", "elf")));
    writeStaging("user-1", EMPTY_STAGING);
    expect(window.localStorage.getItem(stagingKey("user-1"))).toBeNull();
  });

  test("junk reads as an empty list, and bad rows are dropped", () => {
    expect(parseStaging("not json")).toEqual(EMPTY_STAGING);
    expect(parseStaging("[]")).toEqual(EMPTY_STAGING);
    expect(parseStaging(JSON.stringify({ cards: [{ key: 1 }, staged("a", "elf")], decks: [{}] }))).toEqual(
      withCards(staged("a", "elf")),
    );
  });
});

describe("taking cards off", () => {
  test("Undo takes off the last one", () => {
    // Arrange
    const list = withCards(staged("a", "elf"), staged("b", "bolt"));

    // Act
    const next = unstageLast(list);

    // Assert
    expect(next.cards.map((card) => card.key)).toEqual(["a"]);
    expect(unstageLast(EMPTY_STAGING)).toBe(EMPTY_STAGING);
  });

  test("a fixed guess takes off that card's latest copy, wherever it is", () => {
    // Arrange
    const list = withCards(staged("a", "elf"), staged("b", "bolt"), staged("c", "elf"), staged("d", "forest"));

    // Act
    const next = unstageLatest(list, "elf");

    // Assert
    expect(next.cards.map((card) => card.key)).toEqual(["a", "b", "d"]);
  });

  test("Remove takes off one by key, and a deck nothing uses goes with it", () => {
    // Arrange
    const list: Staging = {
      cards: [staged("a", "elf", { deckKey: "d1" }), staged("b", "bolt")],
      decks: [{ key: "d1", id: null, name: "Elves" }],
    };

    // Act
    const next = unstageKey(list, "a");
    const keptForRun = unstageKey(list, "a", "d1");

    // Assert
    expect(next).toEqual({ cards: [staged("b", "bolt")], decks: [] });
    expect(keptForRun.decks).toHaveLength(1);
  });
});

describe("fixing cards", () => {
  test("swapping a guess makes it the picked card, not a guess", () => {
    // Arrange
    const list = withCards(
      staged("a", "bolt-2xm", { guess: { tier: "guess", options: [] }, detail: "2XM #141", finish: "foil" }),
    );

    // Act
    const next = swapStaged(list, "a", {
      id: "bolt-m11",
      name: "Lightning Bolt",
      score: 0.9,
      imageUrl: "m11.jpg",
      detail: "M11 #149",
      finishes: ["nonfoil", "foil"],
    });

    // Assert
    expect(next.cards[0]).toEqual(
      staged("a", "bolt-m11", {
        name: "Lightning Bolt",
        imageUrl: "m11.jpg",
        detail: "M11 #149",
        finishes: ["nonfoil", "foil"],
        finish: "nonfoil",
      }),
    );
    expect(next.cards[0]).not.toHaveProperty("guess", expect.anything());
  });

  test("one commander per deck: picking another moves the old one back", () => {
    // Arrange
    let list = withCards(
      staged("a", "elf", { deckKey: "d1", board: "main" }),
      staged("b", "lord", { deckKey: "d1", board: "main" }),
      staged("c", "other", { deckKey: "d2", board: "commander" }),
      staged("d", "loose"),
    );

    // Act
    list = setStagedCommander(list, "a", true);
    list = setStagedCommander(list, "b", true);

    // Assert
    expect(list.cards.map((card) => card.board)).toEqual(["main", "commander", "commander", undefined]);
    expect(setStagedCommander(list, "d", true)).toBe(list);
    expect(setStagedCommander(list, "b", false).cards[1]?.board).toBe("main");
  });

  test("upsertDeck adds a deck once and renames it after", () => {
    const once = upsertDeck(EMPTY_STAGING, { key: "d1", id: null, name: "Deck run, Dec 1" });
    const renamed = upsertDeck(once, { key: "d1", id: null, name: "Elves" });
    expect(renamed.decks).toEqual([{ key: "d1", id: null, name: "Elves" }]);
  });

  test("stageCard adds to the end", () => {
    expect(stageCard(withCards(staged("a", "elf")), staged("b", "bolt")).cards.map((c) => c.key)).toEqual(["a", "b"]);
  });
});

describe("foilChoice", () => {
  test.each([
    [undefined, { plain: "nonfoil", shiny: "foil" }],
    [["nonfoil", "foil"], { plain: "nonfoil", shiny: "foil" }],
    [["nonfoil", "etched"], { plain: "nonfoil", shiny: "etched" }],
    [["nonfoil"], null],
    [["foil"], null],
  ])("finishes %p offer %p", (finishes, expected) => {
    expect(foilChoice({ finishes })).toEqual(expected);
  });
});
