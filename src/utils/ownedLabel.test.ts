import { inDecksLabel, ownedElsewhereLabel, ownedLabel, printingCopiesLabel, printingName } from "./ownedLabel";

const owned = (thisPrinting: number, anyPrinting: number, decks = 0) => ({
  thisPrinting,
  anyPrinting,
  inDecks: Array.from({ length: decks }, () => ({ count: 1 })),
});

describe("ownedLabel", () => {
  test("says nothing when you have none or it isn't loaded", () => {
    expect(ownedLabel(undefined)).toBeNull();
    expect(ownedLabel(owned(0, 0))).toBeNull();
  });

  test("just the count when every copy is this printing", () => {
    expect(ownedLabel(owned(1, 1))).toBe("You have 1");
  });

  test("says how many are this printing when some aren't", () => {
    expect(ownedLabel(owned(2, 3))).toBe("You have 3 (2 of this printing)");
  });

  test("says they're other printings when none are this one", () => {
    expect(ownedLabel(owned(0, 2))).toBe("You have 2 in other printings");
  });
});

describe("inDecksLabel", () => {
  test("counts decks", () => {
    expect(inDecksLabel(owned(0, 0))).toBeNull();
    expect(inDecksLabel(owned(0, 0, 1))).toBe("In 1 deck");
    expect(inDecksLabel(owned(0, 0, 3))).toBe("In 3 decks");
  });
});

describe("ownedElsewhereLabel", () => {
  const deck = (deckId: string, name: string, built = false) => ({ deckId, name, built, count: 1 });

  test("own none when nothing is loaded or owned", () => {
    expect(ownedElsewhereLabel(undefined)).toBe("Own none");
    expect(ownedElsewhereLabel(owned(0, 0))).toBe("Own none");
  });

  test("the count alone when no deck holds it", () => {
    expect(ownedElsewhereLabel(owned(1, 3))).toBe("Own 3");
  });

  test("built decks first, the deck you're in left out", () => {
    const counts = { ...owned(2, 2), inDecks: [deck("a", "Burn"), deck("b", "Elves", true), deck("me", "This one")] };
    expect(ownedElsewhereLabel(counts, "me")).toBe("Own 2 · in Elves (built), Burn");
  });

  test("names two decks and counts the rest", () => {
    const counts = { ...owned(1, 1), inDecks: [deck("a", "A"), deck("b", "B"), deck("c", "C"), deck("d", "D")] };
    expect(ownedElsewhereLabel(counts)).toBe("Own 1 · in A, B +2");
  });
});

describe("printingName", () => {
  test("set name and number, or the set code, or unknown", () => {
    const row = { setName: "Zendikar", setCode: "zen", collectorNumber: "214", owned: 0, inDecks: 0 };
    expect(printingName(row)).toBe("Zendikar #214");
    expect(printingName({ ...row, setName: null })).toBe("ZEN #214");
    expect(printingName({ ...row, setName: null, setCode: null, collectorNumber: null })).toBe("Unknown set");
  });
});

describe("printingCopiesLabel", () => {
  const row = (owned: number, inDecks: number) => ({ setName: null, setCode: null, collectorNumber: null, owned, inDecks });
  test("owned copies, then how many sit in decks", () => {
    expect(printingCopiesLabel(row(2, 0))).toBe("Own 2");
    expect(printingCopiesLabel(row(1, 1))).toBe("Own 1 · 1 in a deck");
    expect(printingCopiesLabel(row(0, 2))).toBe("None owned · 2 in decks");
  });
});
