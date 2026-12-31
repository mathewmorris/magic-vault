import {
  addTargetsFor,
  boardLabel,
  boardsFor,
  hasSideboard,
  moveTargetsFor,
  deckArtCrop,
  deckCardImages,
  deckCardPrice,
  deckCardView,
  deckSummary,
  finishChoices,
  groupByType,
  matchesQuery,
  sortDeckEntries,
  type DeckEntryView,
  type DeckViewSource,
} from "./deckCardView";

const buildSource = (overrides: Partial<DeckViewSource> = {}): DeckViewSource => ({
  id: "bolt",
  name: "Lightning Bolt",
  image_uris: { small: "https://cards.scryfall.io/small/bolt.jpg", art_crop: "https://cards.scryfall.io/art_crop/bolt.jpg" },
  card_faces: null,
  mana_cost: "{R}",
  cmc: 1,
  type_line: "Instant",
  oracle_text: "Lightning Bolt deals 3 damage to any target.",
  color_identity: ["R"],
  finishes: ["nonfoil", "foil"],
  artist: "Christopher Moeller",
  rarity: "uncommon",
  set: "a25",
  price: { prices: { usd: "1.50", usd_foil: "4.00" } },
  ...overrides,
});

const entry = (overrides: Partial<DeckViewSource>, count = 1, board: DeckEntryView["board"] = "main"): DeckEntryView => ({
  view: deckCardView(buildSource(overrides)),
  count,
  board,
});

describe("deckArtCrop", () => {
  test("uses the card's own art crop", () => {
    expect(deckArtCrop(buildSource())).toBe("https://cards.scryfall.io/art_crop/bolt.jpg");
  });

  test("falls back to the front face for a double-faced card", () => {
    const card = buildSource({
      image_uris: null,
      card_faces: [{ image_uris: { art_crop: "front.jpg" } }, { image_uris: { art_crop: "back.jpg" } }],
    });
    expect(deckArtCrop(card)).toBe("front.jpg");
  });

  test("is null when there's no art", () => {
    expect(deckArtCrop(buildSource({ image_uris: null }))).toBeNull();
  });
});

describe("deckCardImages", () => {
  test("is the one whole-card image for a normal card", () => {
    const card = buildSource({ image_uris: { normal: "https://cards.scryfall.io/normal/bolt.jpg" } });
    expect(deckCardImages(card)).toEqual(["https://cards.scryfall.io/normal/bolt.jpg"]);
  });

  test("is front then back for a double-faced card", () => {
    const card = buildSource({
      image_uris: null,
      card_faces: [{ image_uris: { normal: "front.jpg" } }, { image_uris: { normal: "back.jpg" } }],
    });
    expect(deckCardImages(card)).toEqual(["front.jpg", "back.jpg"]);
  });

  test("keeps one image for a split or adventure card, which has faces but one picture", () => {
    const card = buildSource({
      image_uris: { normal: "whole.jpg" },
      card_faces: [{ name: "Fire" }, { name: "Ice" }] as unknown,
    });
    expect(deckCardImages(card)).toEqual(["whole.jpg"]);
  });

  test("is empty when there are no images", () => {
    expect(deckCardImages(buildSource({ image_uris: null }))).toEqual([]);
  });
});

describe("deckCardPrice", () => {
  test("prices the usual finish", () => {
    expect(deckCardPrice(buildSource())).toBe(150);
  });

  test("uses another finish when the usual one has no price", () => {
    expect(deckCardPrice(buildSource({ price: { prices: { usd: null, usd_foil: "4.00" } } }))).toBe(400);
  });

  test("a foil-only card is priced as foil", () => {
    expect(deckCardPrice(buildSource({ finishes: ["foil"] }))).toBe(400);
  });

  test("is null without any price", () => {
    expect(deckCardPrice(buildSource({ price: null }))).toBeNull();
  });
});

describe("deckCardView", () => {
  test("takes cost, type, text and artist from the front face when the top level has none", () => {
    const view = deckCardView(
      buildSource({
        mana_cost: null,
        type_line: null,
        oracle_text: null,
        artist: null,
        card_faces: [
          { mana_cost: "{1}{G}", type_line: "Creature — Human Werewolf", oracle_text: "Front text", artist: "Jane" },
          { mana_cost: "", type_line: "Creature — Werewolf", oracle_text: "Back text", artist: "Jane" },
        ],
      })
    );

    expect(view).toMatchObject({
      manaCost: "{1}{G}",
      typeLine: "Creature — Human Werewolf",
      oracleText: "Front text\nBack text",
      artist: "Jane",
      group: "creatures",
    });
  });

  test("a missing mana value counts as 0", () => {
    expect(deckCardView(buildSource({ cmc: null })).manaValue).toBe(0);
  });
});

describe("matchesQuery", () => {
  const view = deckCardView(buildSource());

  test.each(["bolt", "INSTANT", "3 damage", "  "])("%p matches", (query) => {
    expect(matchesQuery(view, query)).toBe(true);
  });

  test("something else doesn't", () => {
    expect(matchesQuery(view, "counterspell")).toBe(false);
  });
});

describe("sortDeckEntries", () => {
  const ring = entry({ id: "ring", name: "Sol Ring", cmc: 1, price: { prices: { usd: "2.00" } } });
  const bolt = entry({ id: "bolt", name: "Lightning Bolt", cmc: 1 });
  const dragon = entry({ id: "dragon", name: "Shivan Dragon", cmc: 6, price: null });

  test("by name", () => {
    expect(sortDeckEntries([ring, dragon, bolt], "name").map((e) => e.view.id)).toEqual(["bolt", "dragon", "ring"]);
  });

  test("by mana value, then name", () => {
    expect(sortDeckEntries([dragon, ring, bolt], "manaValue").map((e) => e.view.id)).toEqual(["bolt", "ring", "dragon"]);
  });

  test("by price, priciest first and unpriced last", () => {
    expect(sortDeckEntries([dragon, bolt, ring], "price").map((e) => e.view.id)).toEqual(["ring", "bolt", "dragon"]);
  });

  test("by type in section order, then by name", () => {
    const forest = entry({ id: "forest", name: "Forest", type_line: "Basic Land — Forest" });
    const elf = entry({ id: "elf", name: "Llanowar Elves", type_line: "Creature — Elf Druid" });
    const shock = entry({ id: "shock", name: "Shock" });

    expect(sortDeckEntries([forest, shock, bolt, elf], "type").map((e) => e.view.id)).toEqual([
      "elf",
      "bolt",
      "shock",
      "forest",
    ]);
  });

  test("lands first, then the rest, by name inside each part", () => {
    const tower = entry({ id: "tower", name: "Command Tower", type_line: "Land" });
    const forest = entry({ id: "forest", name: "Forest", type_line: "Basic Land — Forest" });
    const seat = entry({ id: "seat", name: "Seat of the Synod", type_line: "Artifact Land" });

    expect(sortDeckEntries([ring, seat, bolt, forest, tower], "lands").map((e) => e.view.id)).toEqual([
      "tower",
      "forest",
      "seat",
      "bolt",
      "ring",
    ]);
  });
});

describe("groupByType", () => {
  test("sorted by lands, the Lands group comes first and the rest keep their order", () => {
    const land = entry({ id: "tower", name: "Command Tower", type_line: "Land" });
    const elf = entry({ id: "elf", name: "Llanowar Elves", type_line: "Creature — Elf Druid" });
    const bolt = entry({});

    expect(groupByType([bolt, elf, land], "lands").map(({ group }) => group)).toEqual(["lands", "creatures", "instants"]);
  });

  test("groups in deck order and skips empty groups", () => {
    const land = entry({ id: "tower", name: "Command Tower", type_line: "Land" });
    const elf = entry({ id: "elf", name: "Llanowar Elves", type_line: "Creature — Elf Druid" });
    const bolt = entry({});

    expect(groupByType([land, bolt, elf]).map(({ group, entries }) => [group, entries.map((e) => e.view.id)])).toEqual([
      ["creatures", ["elf"]],
      ["instants", ["bolt"]],
      ["lands", ["tower"]],
    ]);
  });
});

describe("boards", () => {
  test("commander decks call the sideboard a maybe board", () => {
    expect(boardLabel("side", "commander")).toBe("Outside the deck");
    expect(boardLabel("side", "modern")).toBe("Sideboard");
  });

  test("only formats with a commander get the commander board", () => {
    expect(boardsFor("commander")).toEqual(["commander", "main"]);
    expect(boardsFor("modern")).toEqual(["main", "side"]);
    expect(boardsFor("modern", ["commander"])).toEqual(["commander", "main", "side"]);
  });

  test("commander formats have no sideboard unless cards already sit there", () => {
    expect(hasSideboard("commander")).toBe(false);
    expect(hasSideboard("oathbreaker")).toBe(false);
    expect(hasSideboard("modern")).toBe(true);
    expect(boardsFor("brawl")).toEqual(["commander", "main"]);
    expect(boardsFor("commander", ["side"])).toEqual(["commander", "main", "side"]);
  });

  test("the sideboard is never a place to move or add to in a format without one", () => {
    const boards = boardsFor("commander", ["side"]);
    expect(moveTargetsFor(boards, "main", "commander")).toEqual(["commander"]);
    // Cards already on the side can still move back.
    expect(moveTargetsFor(boards, "side", "commander")).toEqual(["commander", "main"]);
    expect(addTargetsFor(boards, "commander")).toEqual(["commander", "main"]);
    expect(moveTargetsFor(boardsFor("modern"), "main", "modern")).toEqual(["side"]);
    expect(addTargetsFor(boardsFor("modern"), "modern")).toEqual(["main", "side"]);
  });
});

describe("deckSummary", () => {
  test("counts main plus commander and leaves the sideboard out of the value and colors", () => {
    const summary = deckSummary([
      entry({}, 4),
      entry({ id: "atraxa", name: "Atraxa", color_identity: ["W", "U", "B", "G"], price: null }, 1, "commander"),
      entry({ id: "swords", name: "Swords to Plowshares", color_identity: ["W"], price: { prices: { usd: "3.00" } } }, 2, "side"),
    ]);

    expect(summary).toEqual({
      cards: 5,
      sideboard: 2,
      totalCents: 4 * 150,
      unpriced: 1,
      colors: ["W", "U", "B", "R", "G"],
    });
  });
});

describe("finishChoices", () => {
  it("offers non-foil plus the shiny finishes the card comes in", () => {
    expect(finishChoices(["nonfoil", "foil"])).toStrictEqual(["nonfoil", "foil"]);
    expect(finishChoices(["foil", "etched"])).toStrictEqual(["nonfoil", "foil", "etched"]);
  });

  it("offers nothing for a card only printed non-foil", () => {
    expect(finishChoices(["nonfoil"])).toStrictEqual([]);
  });

  it("offers all three when the card has no finishes stored", () => {
    expect(finishChoices([])).toStrictEqual(["nonfoil", "foil", "etched"]);
  });
});
