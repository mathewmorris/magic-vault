import { arenaName, deckExportFilename, exportDeck, type DeckExportEntry } from "./deckExport";
import { parseDeckList, toDeckListLine } from "./deckList";

const entry = (
  name: string,
  board: DeckExportEntry["board"],
  count = 1,
  set: string | null = null,
  collectorNumber: string | null = null,
  layout: string | null = "normal",
): DeckExportEntry => ({ count, board, card: { name, set, collector_number: collectorNumber, layout } });

const deck: DeckExportEntry[] = [
  entry("Sol Ring", "main", 1, "c21", "263"),
  entry("Duress", "side", 2, "m21", "96"),
  entry("Ragavan, Nimble Pilferer", "commander", 1, "mh2", "138"),
  entry("Lightning Bolt", "main", 4, "a25", "141"),
];

describe("exportDeck", () => {
  test("text puts the commander first, then the deck, then the sideboard", () => {
    // Act
    const text = exportDeck(deck, "text");

    // Assert
    expect(text).toBe(
      "Commander\n1 Ragavan, Nimble Pilferer\n\nDeck\n1 Sol Ring\n4 Lightning Bolt\n\nSideboard\n2 Duress\n",
    );
  });

  test("text for a main deck alone is just the lines", () => {
    expect(exportDeck([entry("Sol Ring", "main"), entry("Opt", "main", 4)], "text")).toBe("1 Sol Ring\n4 Opt\n");
  });

  test("an empty deck exports nothing", () => {
    expect(exportDeck([], "text")).toBe("");
    expect(exportDeck([], "arena")).toBe("");
  });

  test("arena adds the printing and always has a Deck header", () => {
    expect(exportDeck(deck, "arena")).toBe(
      "Commander\n1 Ragavan, Nimble Pilferer (MH2) 138\n\nDeck\n1 Sol Ring (C21) 263\n4 Lightning Bolt (A25) 141\n\nSideboard\n2 Duress (M21) 96\n",
    );
    expect(exportDeck([entry("Opt", "main", 4)], "arena")).toBe("Deck\n4 Opt\n");
  });

  test("arena names a two-faced card by its front and a split card by both halves", () => {
    expect(arenaName({ name: "Delver of Secrets // Insectile Aberration", set: null, collector_number: null, layout: "transform" })).toBe(
      "Delver of Secrets",
    );
    expect(arenaName({ name: "Fire // Ice", set: null, collector_number: null, layout: "split" })).toBe("Fire // Ice");
  });

  test("moxfield is a CSV with a Board column, commanders first", () => {
    expect(exportDeck(deck, "moxfield")).toBe(
      [
        "Count,Name,Edition,Collector Number,Foil,Board",
        '1,"Ragavan, Nimble Pilferer",mh2,138,,commanders',
        "1,Sol Ring,c21,263,,mainboard",
        "4,Lightning Bolt,a25,141,,mainboard",
        "2,Duress,m21,96,,sideboard",
        "",
      ].join("\r\n"),
    );
  });

  test.each(["text", "arena", "moxfield"] as const)("%s reads back onto the same boards", (format) => {
    const lines = parseDeckList(exportDeck(deck, format)).rows.map(toDeckListLine);

    expect(lines.map(({ board, count, name }) => `${board}:${count}:${name}`).sort()).toEqual(
      ["commander:1:Ragavan, Nimble Pilferer", "main:1:Sol Ring", "main:4:Lightning Bolt", "side:2:Duress"].sort(),
    );
  });
});

describe("deckExportFilename", () => {
  test("slugs the deck name with the right extension", () => {
    expect(deckExportFilename("Ragavan Burn!", "moxfield")).toBe("ragavan-burn.csv");
    expect(deckExportFilename("Ragavan Burn!", "arena")).toBe("ragavan-burn.txt");
    expect(deckExportFilename("", "text")).toBe("deck.txt");
  });
});
