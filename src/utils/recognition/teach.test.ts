import type { CardFacts, LoggedCandidate, PartReads, ScanLogEntry } from "./scanLog";
import { checkPart, labelScan, nameReadScore, partReport, weakestPart, wrongParts, type PartScore } from "./teach";

const M12: CardFacts = {
  set: "m12",
  number: "140",
  year: 2011,
  released: "2011-07-15",
  rarity: "common",
  finishes: ["nonfoil", "foil"],
  border: "black",
  frame: "2003",
};

const grenade = (facts: CardFacts = M12, id = "m12"): LoggedCandidate => ({
  id,
  name: "Goblin Grenade",
  printing: `${facts.set ?? ""} ${facts.number ?? ""}`.trim(),
  score: 1,
  similarity: null,
  cues: {},
  facts,
});

function entry(reads: PartReads | undefined, extra: Partial<ScanLogEntry> = {}): ScanLogEntry {
  return {
    at: "2026-12-01T00:00:00.000Z",
    how: "auto",
    chosen: "m12",
    confident: true,
    candidates: [grenade(), grenade({ ...M12, set: "a25", number: "120", year: 2018, released: "2018-03-16" }, "a25")],
    ...(reads ? { reads } : {}),
    ...extra,
  };
}

describe("checkPart", () => {
  test("a name read with noise past it still counts as right", () => {
    // Arrange
    const reads: PartReads = { name: "Goblin Grenade hi OF" };
    // Act
    const check = checkPart("name", reads, grenade());
    // Assert
    expect(check).toEqual({ verdict: "right", read: "Goblin Grenade hi OF", expected: "Goblin Grenade" });
  });

  test("a different name is wrong, no name is not read", () => {
    expect(checkPart("name", { name: "Lightning Bolt" }, grenade()).verdict).toBe("wrong");
    expect(checkPart("name", { name: null }, grenade()).verdict).toBe("unread");
    expect(checkPart("name", {}, grenade()).verdict).toBe("unread");
  });

  test("set code and number ignore case, leading zeros and the token prefix", () => {
    expect(checkPart("set", { set: "M12" }, grenade()).verdict).toBe("right");
    expect(checkPart("set", { set: "neo" }, grenade({ ...M12, set: "tneo" })).verdict).toBe("right");
    expect(checkPart("set", { set: "m11" }, grenade()).verdict).toBe("wrong");
    expect(checkPart("number", { number: "0140" }, grenade()).verdict).toBe("right");
    expect(checkPart("number", { number: "141" }, grenade())).toEqual({ verdict: "wrong", read: "141", expected: "140" });
  });

  test("the copyright year fits that year's release or the next", () => {
    expect(checkPart("year", { year: 2011 }, grenade()).verdict).toBe("right");
    expect(checkPart("year", { year: 2010 }, grenade()).verdict).toBe("right");
    expect(checkPart("year", { year: 2009 }, grenade())).toEqual({
      verdict: "wrong",
      read: "© 2009",
      expected: "released 2011",
    });
  });

  test("a foil mark is only wrong when the printing can't have that finish", () => {
    const nonfoilOnly = grenade({ ...M12, finishes: ["nonfoil"] });
    expect(checkPart("foil", { foil: "foil" }, nonfoilOnly).verdict).toBe("wrong");
    expect(checkPart("foil", { foil: "nonfoil" }, nonfoilOnly).verdict).toBe("right");
    expect(checkPart("foil", { foil: "foil" }, grenade()).verdict).toBe("right");
    expect(checkPart("foil", { foil: "foil" }, grenade({ ...M12, finishes: null })).verdict).toBe("unknown");
  });

  test("a symbol under the match line read nothing; the 1993 frame can't be checked", () => {
    expect(checkPart("symbol", { symbol: { set: "m12", score: 0.8 } }, grenade()).verdict).toBe("right");
    expect(checkPart("symbol", { symbol: { set: "a25", score: 0.8 } }, grenade()).verdict).toBe("wrong");
    expect(checkPart("symbol", { symbol: { set: "m12", score: 0.3 } }, grenade()).verdict).toBe("unread");
    expect(checkPart("symbol", { symbol: { set: "lea", score: 0.9 } }, grenade({ ...M12, frame: "1993" })).verdict).toBe(
      "unknown",
    );
  });

  test("rarity goes by the letter when there is one, else the symbol colour", () => {
    expect(checkPart("rarity", { rarityLetter: "C", rarityColour: "rare" }, grenade()).verdict).toBe("right");
    expect(checkPart("rarity", { rarityLetter: "R" }, grenade()).verdict).toBe("wrong");
    expect(checkPart("rarity", { rarityColour: "uncommon" }, grenade()).verdict).toBe("wrong");
    // Before Exodus every symbol was black, so its colour says nothing.
    const tempest = grenade({ ...M12, frame: "1997", released: "1997-10-14" });
    expect(checkPart("rarity", { rarityColour: "common" }, tempest).verdict).toBe("unknown");
  });

  test("border", () => {
    expect(checkPart("border", { border: "black" }, grenade()).verdict).toBe("right");
    expect(checkPart("border", { border: "white" }, grenade()).verdict).toBe("wrong");
  });

  test("an older log with no card facts can't check anything", () => {
    const old: LoggedCandidate = { ...grenade(), facts: undefined };
    expect(checkPart("number", { number: "140" }, old).verdict).toBe("unknown");
  });
});

describe("nameReadScore", () => {
  test("scores either face of a double-faced card", () => {
    expect(nameReadScore("Delver of Secrets", "Delver of Secrets // Insectile Aberration")).toBe(1);
    expect(nameReadScore("Insectile Aberration", "Delver", ["Delver", "Insectile Aberration"])).toBe(1);
  });
});

describe("labelScan", () => {
  test("checks every part against the card kept", () => {
    // Arrange
    const scan = entry({ name: "Goblin Grenade", set: null, number: "120", year: 2011 });
    // Act
    const labels = labelScan(scan)!;
    // Assert
    expect(labels.name.verdict).toBe("right");
    expect(labels.set.verdict).toBe("unread");
    expect(labels.number.verdict).toBe("wrong");
    expect(labels.year.verdict).toBe("right");
    expect(wrongParts(scan)).toEqual(["number"]);
  });

  test("follows a fixed card: relabelled to A25, the number read right after all", () => {
    const labels = labelScan(entry({ number: "120" }, { chosen: "a25", relabelledFrom: "m12" }))!;
    expect(labels.number.verdict).toBe("right");
  });

  test("undone, not listed, or logged without reads: nothing to label", () => {
    expect(labelScan(entry({ name: "x" }, { undone: true }))).toBeNull();
    expect(labelScan(entry({ name: "x" }, { notListed: true }))).toBeNull();
    expect(labelScan(entry(undefined))).toBeNull();
  });
});

describe("partReport", () => {
  test("counts each part over the last N labelled scans only", () => {
    // Arrange: two old scans with the number wrong, then three with it right.
    const entries = [
      entry({ number: "999" }),
      entry({ number: "999" }),
      entry({ number: "140" }),
      entry({ number: "140" }, { undone: true }),
      entry(undefined),
      entry({ number: "140", name: "Goblin Grenade" }),
      entry({ number: null }),
    ];
    // Act
    const all = partReport(entries);
    const last = partReport(entries, 3);
    // Assert
    expect(all.scans).toBe(5);
    expect(all.parts.find((p) => p.part === "number")).toEqual({
      part: "number",
      right: 2,
      wrong: 2,
      unread: 1,
      unknown: 0,
    });
    expect(last.scans).toBe(3);
    expect(last.parts.find((p) => p.part === "number")).toMatchObject({ right: 2, wrong: 0, unread: 1 });
    expect(last.parts.find((p) => p.part === "name")).toMatchObject({ right: 1, unread: 2 });
  });
});

describe("weakestPart", () => {
  const score = (part: PartScore["part"], right: number, wrong: number): PartScore => ({
    part,
    right,
    wrong,
    unread: 0,
    unknown: 0,
  });

  test("the lowest share right among parts read enough", () => {
    const parts = [score("name", 9, 1), score("number", 6, 4), score("year", 0, 2)];
    expect(weakestPart(parts)?.part).toBe("number");
  });

  test("ties go to the one wrong more often; nothing wrong means nothing to teach", () => {
    expect(weakestPart([score("name", 2, 2), score("set", 4, 4)])?.part).toBe("set");
    expect(weakestPart([score("name", 10, 0)])).toBeNull();
  });
});
