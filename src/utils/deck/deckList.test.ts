import { ImportParseError } from "~/utils/import/types";
import { parseDeckList, toDeckListLine } from "./deckList";

const lines = (text: string) => parseDeckList(text).rows.map(toDeckListLine);

describe("parseDeckList", () => {
  test("reads a plain Moxfield list into the main deck", () => {
    // Arrange
    const text = "1 Sol Ring\n1x Sol Ring (C21) 263 *F*\n4 Lightning Bolt";

    // Act
    const result = parseDeckList(text);

    // Assert
    expect(result.format).toBe("text");
    expect(result.errors).toEqual([]);
    expect(result.rows.map(toDeckListLine)).toEqual([
      { board: "main", count: 1, name: "Sol Ring" },
      { board: "main", count: 1, name: "Sol Ring", set: "c21", collectorNumber: "263", foil: true },
      { board: "main", count: 4, name: "Lightning Bolt" },
    ]);
  });

  test("reads an MTG Arena export with every section", () => {
    const text = [
      "About",
      "Name Ragavan Burn",
      "",
      "Commander",
      "1 Ragavan, Nimble Pilferer (MH2) 138",
      "",
      "Companion",
      "1 Lurrus of the Dream-Den (IKO) 226",
      "",
      "Deck",
      "1 Sol Ring (C21) 263",
      "1 Lightning Bolt (A25) 141",
      "",
      "Sideboard",
      "2 Duress (M21) 96",
    ].join("\n");

    expect(lines(text)).toEqual([
      { board: "commander", count: 1, name: "Ragavan, Nimble Pilferer", set: "mh2", collectorNumber: "138" },
      { board: "side", count: 1, name: "Lurrus of the Dream-Den", set: "iko", collectorNumber: "226" },
      { board: "main", count: 1, name: "Sol Ring", set: "c21", collectorNumber: "263" },
      { board: "main", count: 1, name: "Lightning Bolt", set: "a25", collectorNumber: "141" },
      { board: "side", count: 2, name: "Duress", set: "m21", collectorNumber: "96" },
    ]);
  });

  test("puts the block after MTGO's one blank line on the sideboard", () => {
    const text = "4 Lightning Bolt\n4 Counterspell\n\n2 Duress\n1 Shock\n";

    expect(lines(text).map(({ board, name }) => `${board}:${name}`)).toEqual([
      "main:Lightning Bolt",
      "main:Counterspell",
      "side:Duress",
      "side:Shock",
    ]);
  });

  test("keeps every card in the main deck when blank lines are just spacing", () => {
    const text = "4 Lightning Bolt\n\n4 Counterspell\n\n2 Duress\n";

    expect(lines(text).every((line) => line.board === "main")).toBe(true);
  });

  test("reads SB: lines onto the sideboard", () => {
    const text = "4 Lightning Bolt\nSB: 2 Duress\nSB:1 Shock";

    expect(lines(text)).toEqual([
      { board: "main", count: 4, name: "Lightning Bolt" },
      { board: "side", count: 2, name: "Duress" },
      { board: "side", count: 1, name: "Shock" },
    ]);
  });

  test("skips category headers and doesn't treat their spacing as a sideboard", () => {
    const text = [
      "// Creatures",
      "1 Birds of Paradise",
      "",
      "Instants (2)",
      "1 Lightning Bolt",
      "1 Counterspell",
      "",
      "SIDEBOARD:",
      "1 Duress",
    ].join("\n");

    expect(lines(text).map(({ board, name }) => `${board}:${name}`)).toEqual([
      "main:Birds of Paradise",
      "main:Lightning Bolt",
      "main:Counterspell",
      "side:Duress",
    ]);
  });

  test("puts a Maybeboard on the sideboard and skips tokens", () => {
    const text = "Deck\n1 Sol Ring\n\nMaybeboard\n1 Shock\n\nTokens\n1 Treasure\n";

    expect(lines(text)).toEqual([
      { board: "main", count: 1, name: "Sol Ring" },
      { board: "side", count: 1, name: "Shock" },
    ]);
  });

  test("reads // section comments, *CMDR* and Archidekt categories", () => {
    const text = [
      "// Commander",
      "1 Teferi, Hero of Dominaria",
      "// Mainboard",
      "1x Ragavan, Nimble Pilferer (mh2) 138 *CMDR*",
      "1x Sol Ring (c21) 263 [Ramp]",
      "1x Duress (m21) 96 [Sideboard{noDeck}{noPrice}] ^Have,#37d67a^",
      "1x Thoughtseize [Maybeboard{noDeck}]",
    ].join("\n");

    expect(lines(text).map(({ board, name }) => `${board}:${name}`)).toEqual([
      "commander:Teferi, Hero of Dominaria",
      "commander:Ragavan, Nimble Pilferer",
      "main:Sol Ring",
      "side:Duress",
      "side:Thoughtseize",
    ]);
  });

  test("lists lines it can't read with their line number", () => {
    const result = parseDeckList("Deck\n0 Sol Ring\n1 Opt");

    expect(result.rows.map((row) => row.name)).toEqual(["Opt"]);
    expect(result.errors).toEqual([
      { lineNumber: 2, raw: "0 Sol Ring", message: "The count has to be at least 1." },
    ]);
  });

  test("keeps the raw line and line number for every row", () => {
    const result = parseDeckList("Sideboard\nSB: 2 Duress");

    expect(result.rows[0]).toMatchObject({ lineNumber: 2, raw: "SB: 2 Duress", board: "side", quantity: 2 });
  });

  test("reads a Moxfield CSV with a Board column", () => {
    const text = [
      "Count,Name,Edition,Collector Number,Foil,Board",
      "1,\"Ragavan, Nimble Pilferer\",mh2,138,,commanders",
      "1,Sol Ring,c21,263,foil,mainboard",
      "2,Duress,m21,96,,sideboard",
      "1,Shock,m21,159,,maybeboard",
    ].join("\r\n");

    const result = parseDeckList(text);

    expect(result.format).toBe("moxfield");
    expect(result.rows.map(toDeckListLine)).toEqual([
      { board: "commander", count: 1, name: "Ragavan, Nimble Pilferer", set: "mh2", collectorNumber: "138" },
      { board: "main", count: 1, name: "Sol Ring", set: "c21", collectorNumber: "263", foil: true },
      { board: "side", count: 2, name: "Duress", set: "m21", collectorNumber: "96" },
      { board: "side", count: 1, name: "Shock", set: "m21", collectorNumber: "159" },
    ]);
  });

  test("reads an Archidekt CSV's Categories column", () => {
    const text = [
      "Quantity,Name,Finish,Edition Code,Collector Number,Categories",
      "1,Sol Ring,Normal,c21,263,Ramp",
      "1,Teferi Hero of Dominaria,Normal,dom,207,Commander",
      "1,Duress,Normal,m21,96,\"Sideboard,Discard\"",
    ].join("\n");

    expect(lines(text).map(({ board, name }) => `${board}:${name}`)).toEqual([
      "main:Sol Ring",
      "commander:Teferi Hero of Dominaria",
      "side:Duress",
    ]);
  });

  test("puts every CSV card in the main deck when there's no board column", () => {
    const text = "Count,Name,Edition\n4,Lightning Bolt,a25\n";

    expect(lines(text)).toEqual([{ board: "main", count: 4, name: "Lightning Bolt", set: "a25" }]);
  });

  test("throws for a CSV it can't read", () => {
    expect(() => parseDeckList("Count,Name\n\"1,Sol Ring")).toThrow(ImportParseError);
  });
});
