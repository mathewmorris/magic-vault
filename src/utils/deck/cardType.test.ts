import { cardTypeGroup, cardTypeGroups, compareTypes, matchesType, typesIn } from "./cardType";

describe("cardTypeGroup", () => {
  test.each([
    ["Legendary Creature — Elf Druid", "creatures"],
    ["Artifact Creature — Golem", "creatures"],
    ["Land Creature — Forest Dryad", "creatures"],
    ["Instant", "instants"],
    ["Kindred Instant — Elf", "instants"],
    ["Sorcery", "sorceries"],
    ["Artifact", "artifacts"],
    ["Legendary Enchantment Artifact", "artifacts"],
    ["Enchantment — Aura", "enchantments"],
    ["Legendary Planeswalker — Jace", "planeswalkers"],
    ["Basic Land — Forest", "lands"],
    ["Artifact Land", "lands"],
    ["Battle — Siege", "other"],
    ["Instant // Land", "instants"],
    ["Land // Creature — Elf", "lands"],
  ])("%s goes under %s", (typeLine, group) => {
    expect(cardTypeGroup(typeLine)).toBe(group);
  });

  test("a subtype that looks like a type doesn't count", () => {
    // Not a real card: the type is Enchantment, "Creature" is only a subtype.
    expect(cardTypeGroup("Enchantment — Creature")).toBe("enchantments");
  });

  test("an unknown type line goes under other", () => {
    expect(cardTypeGroup(null)).toBe("other");
    expect(cardTypeGroup("")).toBe("other");
  });
});

describe("cardTypeGroups", () => {
  test.each([
    ["Artifact Creature — Golem", ["creatures", "artifacts"]],
    ["Land Creature — Forest Dryad", ["creatures", "lands"]],
    ["Artifact Land", ["lands", "artifacts"]],
    ["Instant", ["instants"]],
    ["Instant // Land", ["instants"]],
    ["Battle — Siege", ["other"]],
    [null, ["other"]],
  ])("%s has every one of its types, its deck section first", (typeLine, groups) => {
    expect(cardTypeGroups(typeLine)).toEqual(groups);
    expect(cardTypeGroup(typeLine)).toBe(groups[0]);
  });
});

describe("matchesType", () => {
  test("a card with two types shows under both", () => {
    expect(matchesType("Artifact Creature — Golem", "artifacts")).toBe(true);
    expect(matchesType("Artifact Creature — Golem", "creatures")).toBe(true);
    expect(matchesType("Artifact Creature — Golem", "lands")).toBe(false);
  });

  test("no pick lets everything through", () => {
    expect(matchesType("Instant", null)).toBe(true);
    expect(matchesType(null, null)).toBe(true);
  });
});

describe("typesIn", () => {
  test("lists each type once, in deck order", () => {
    expect(typesIn(["Basic Land — Forest", "Artifact Creature — Golem", "Land", null])).toEqual([
      "creatures",
      "artifacts",
      "lands",
      "other",
    ]);
    expect(typesIn([])).toEqual([]);
  });
});

describe("compareTypes", () => {
  test("goes in deck order, then by subtype, with no subtype first", () => {
    const sorted = [
      "Basic Land — Forest",
      "Artifact — Equipment",
      "Land",
      "Creature — Goblin",
      "Artifact",
      "Legendary Creature — Elf Druid",
      "Instant",
    ].sort(compareTypes);

    expect(sorted).toEqual([
      "Legendary Creature — Elf Druid",
      "Creature — Goblin",
      "Instant",
      "Artifact",
      "Artifact — Equipment",
      "Land",
      "Basic Land — Forest",
    ]);
  });
});
