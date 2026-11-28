import { inDecksLabel, ownedLabel } from "./ownedLabel";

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
