import {
  cardFrameEra,
  isDigitalOnly,
  parseTypeLine,
  readFrameEra,
  typeLineCue,
} from "./printingCues";

describe("isDigitalOnly", () => {
  test("Magic Online and Arena sets", () => {
    for (const set of ["prm", "vma", "TPR", "me4", "ha3", "akr", "y22", "ymid", "yneo"]) expect(isDigitalOnly({ set })).toBe(true);
  });

  test("paper sets, promos included", () => {
    for (const set of ["ons", "wc03", "g08", "ori", "pori", "plst", "sld", "m12", "j22", "yld", null]) {
      expect(isDigitalOnly({ set })).toBe(false);
    }
  });
});

describe("frame era", () => {
  test("from Scryfall's frame when it's there", () => {
    expect(cardFrameEra({ frame: "1997", released_at: "2020-01-01" })).toEqual({ era: "old", inferred: false });
    expect(cardFrameEra({ frame: "2003" })).toEqual({ era: "2003", inferred: false });
    expect(cardFrameEra({ frame: "2015" })).toEqual({ era: "2015", inferred: false });
  });

  test("guessed from the release date when it isn't", () => {
    expect(cardFrameEra({ frame: null, released_at: "2002-10-07" })).toEqual({ era: "old", inferred: true });
    expect(cardFrameEra({ released_at: "2003-07-28" })).toEqual({ era: "2003", inferred: true });
    expect(cardFrameEra({ released_at: "2015-07-17" })).toEqual({ era: "2015", inferred: true });
    expect(cardFrameEra({})).toBeNull();
  });

  test("what the card in front of the camera reads as", () => {
    expect(readFrameEra({ setCode: "M21" })).toBe("2015");
    expect(readFrameEra({ printedYear: 2002 })).toBe("old");
    expect(readFrameEra({ printedYear: 2003 })).toBe("2003");
    expect(readFrameEra({ printedYear: 2011 })).toBe("2003");
    expect(readFrameEra({ printedYear: 2014 })).toBe("2015");
    expect(readFrameEra({})).toBeNull();
  });
});

describe("parseTypeLine", () => {
  test("splits types from subtypes on the dash, however OCR reads it", () => {
    expect(parseTypeLine("Creature — Goblin\n")).toEqual({ types: ["Creature"], subtypes: ["Goblin"] });
    expect(parseTypeLine("Creature - Goblin Warrior")).toEqual({ types: ["Creature"], subtypes: ["Goblin", "Warrior"] });
    expect(parseTypeLine("Legendary Creature ~ Elf Druid")).toEqual({
      types: ["Legendary", "Creature"],
      subtypes: ["Elf", "Druid"],
    });
    expect(parseTypeLine("Instant")).toEqual({ types: ["Instant"], subtypes: [] });
    expect(parseTypeLine("  ")).toBeNull();
  });
});

describe("typeLineCue", () => {
  const piledriver = { type_line: "Creature — Goblin Warrior" };
  const read = parseTypeLine("Creature — Goblin");

  test("older wording agrees with a printing from before the 2007 type update", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2002-10-07" }, 0, read)?.agreement).toBe(1);
  });

  test("and contradicts one from after it", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2015-07-17" }, 0, read)?.agreement).toBe(-1);
  });

  test("today's wording says nothing about when", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2015-07-17" }, 0, parseTypeLine("Creature — Goblin Warrior"))).toBeNull();
  });

  test("a misread word that isn't one of today's says nothing", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2002-10-07" }, 0, parseTypeLine("Creature — Gremlin"))).toBeNull();
  });

  test("tolerates a letter off", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2002-10-07" }, 0, parseTypeLine("Creature — Gobiin"))?.agreement).toBe(1);
  });

  test("Summon is before 6th Edition", () => {
    const summon = parseTypeLine("Summon — Goblins");
    expect(typeLineCue({ ...piledriver, released_at: "1994-06-01" }, 0, summon)?.agreement).toBeGreaterThan(0.5);
    expect(typeLineCue({ ...piledriver, released_at: "2002-10-07" }, 0, summon)?.agreement).toBeLessThan(-0.5);
  });

  test("a double-faced card's face has its own type line", () => {
    const dfc = {
      type_line: "Creature — Human Werewolf // Creature — Werewolf",
      card_faces: [{ type_line: "Creature — Human Werewolf" }, { type_line: "Creature — Werewolf" }],
      released_at: "2011-09-30",
    };
    // The back face's wording matches the back face, and reads as old wording for the front.
    expect(typeLineCue(dfc, 1, parseTypeLine("Creature — Werewolf"))).toBeNull();
    expect(typeLineCue(dfc, 0, parseTypeLine("Creature — Werewolf"))?.agreement).toBe(-1);
  });

  test("nothing to go on", () => {
    expect(typeLineCue({ ...piledriver, released_at: "2002-10-07" }, 0, null)).toBeNull();
    expect(typeLineCue({ type_line: "Instant", released_at: "2002-10-07" }, 0, parseTypeLine("Instant"))).toBeNull();
    expect(typeLineCue({ type_line: null, released_at: "2002-10-07" }, 0, read)).toBeNull();
  });
});
