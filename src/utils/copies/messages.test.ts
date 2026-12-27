import { addedMessage, removedMessage } from "./messages";

const nothing = { used: [], freed: [], elsewhere: [] };

describe("addedMessage", () => {
  test("says which copy went in", () => {
    expect(addedMessage("Llanowar Elves", { ...nothing, used: ["DOM 168 nonfoil"] })).toBe(
      "Added Llanowar Elves. Used your DOM 168 nonfoil.",
    );
  });

  test("names the decks holding your copies when none is free", () => {
    expect(addedMessage("Sol Ring", { ...nothing, elsewhere: ["Elves"] })).toBe("Added Sol Ring. Your copy is in Elves.");
    expect(addedMessage("Sol Ring", { ...nothing, elsewhere: ["Elves", "Burn", "Mill", "Zoo"] })).toBe(
      "Added Sol Ring. Your copy is in Elves, Burn and 2 more.",
    );
  });

  test("says it's missing when you have none", () => {
    expect(addedMessage("Sol Ring", nothing)).toBe("Added Sol Ring. You have no free copy, so it's missing.");
  });
});

describe("removedMessage", () => {
  test("says which copy came back, and nothing about copies when none did", () => {
    expect(removedMessage("Sol Ring", { ...nothing, freed: ["CMM 410 foil"] })).toBe(
      "Took out Sol Ring. Your CMM 410 foil is back in your collection.",
    );
    expect(removedMessage("Sol Ring", nothing)).toBe("Took out Sol Ring.");
  });
});
