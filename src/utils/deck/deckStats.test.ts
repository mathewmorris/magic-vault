import { type DeckBoard } from "./checkDeck";
import {
  cardCents,
  countPips,
  curveSummary,
  deckStats,
  landColors,
  missingCost,
  type DeckStatsCard,
  type DeckStatsCardFields,
} from "./deckStats";

let nextId = 0;

function card(fields: Partial<DeckStatsCardFields> & { name: string }): DeckStatsCardFields {
  nextId += 1;
  return {
    id: `card-${nextId}`,
    mana_cost: null,
    cmc: null,
    type_line: null,
    oracle_text: null,
    color_identity: [],
    finishes: ["nonfoil", "foil"],
    price: null,
    ...fields,
  };
}

function entry(fields: DeckStatsCardFields, count = 1, board: DeckBoard = "main"): DeckStatsCard {
  return { card: fields, count, board };
}

const usd = (dollars: string) => ({ prices: { usd: dollars, usd_foil: "99.00" } });

const bolt = card({
  name: "Lightning Bolt",
  mana_cost: "{R}",
  cmc: 1,
  type_line: "Instant",
  color_identity: ["R"],
  price: usd("1.50"),
});
const counterspell = card({
  name: "Counterspell",
  mana_cost: "{U}{U}",
  cmc: 2,
  type_line: "Instant",
  color_identity: ["U"],
  price: usd("0.75"),
});
const mountain = card({
  name: "Mountain",
  cmc: 0,
  type_line: "Basic Land — Mountain",
  oracle_text: "({T}: Add {R}.)",
  color_identity: ["R"],
  price: usd("0.10"),
});
const steamVents = card({
  name: "Steam Vents",
  cmc: 0,
  type_line: "Land — Island Mountain",
  oracle_text: "({T}: Add {U} or {R}.)\nAs Steam Vents enters, you may pay 2 life.",
  color_identity: ["U", "R"],
  price: usd("12.00"),
});
const emrakul = card({
  name: "Emrakul, the Aeons Torn",
  mana_cost: "{15}",
  cmc: 15,
  type_line: "Legendary Creature — Eldrazi",
  price: usd("40.00"),
});

describe("deckStats", () => {
  test("counts cards and value across main and commander, sideboard apart", () => {
    // Arrange
    const cards = [
      entry(bolt, 4),
      entry(counterspell, 2, "commander"),
      entry(emrakul, 1, "side"),
    ];

    // Act
    const stats = deckStats(cards);

    // Assert
    expect(stats.totalCards).toBe(6);
    expect(stats.sideboardCards).toBe(1);
    expect(stats.totalCents).toBe(4 * 150 + 2 * 75);
    expect(stats.unpriced).toBe(0);
    expect(stats.topCard).toStrictEqual({ name: "Lightning Bolt", cents: 150 });
  });

  test("uses the non-foil price, or the only finish when there's no non-foil", () => {
    const foilOnly = card({ name: "Foil Promo", finishes: ["foil"], price: { prices: { usd: null, usd_foil: "5.00" } } });

    const stats = deckStats([entry(foilOnly, 2)]);

    expect(stats.totalCents).toBe(1000);
  });

  test("counts rows without a price instead of guessing one", () => {
    const noPrice = card({ name: "Fresh Card", price: null });
    const foilPriceOnly = card({ name: "Odd One", price: { prices: { usd: null, usd_foil: "3.00" } } });

    const stats = deckStats([entry(noPrice, 3), entry(foilPriceOnly), entry(bolt)]);

    expect(stats.unpriced).toBe(2);
    expect(stats.totalCents).toBe(150);
    expect(stats.topCard).toStrictEqual({ name: "Lightning Bolt", cents: 150 });
  });

  test("reads a flattened prices object too", () => {
    expect(cardCents({ prices: { usd: "2.25" }, finishes: ["nonfoil"] })).toBe(225);
  });

  test("builds the curve from non-lands only, 7 and up in one bucket", () => {
    const stats = deckStats([entry(bolt, 4), entry(counterspell, 2), entry(emrakul, 1), entry(mountain, 10)]);

    expect(stats.curve).toStrictEqual([
      { label: "0", count: 0 },
      { label: "1", count: 4 },
      { label: "2", count: 2 },
      { label: "3", count: 0 },
      { label: "4", count: 0 },
      { label: "5", count: 0 },
      { label: "6", count: 0 },
      { label: "7+", count: 1 },
    ]);
    expect(stats.averageManaValue).toBeCloseTo((4 * 1 + 2 * 2 + 15) / 7);
  });

  test("puts half mana values in the bucket below", () => {
    const littleGirl = card({ name: "Little Girl", mana_cost: "{½}{W}", cmc: 0.5, type_line: "Creature — Human Child" });

    const stats = deckStats([entry(littleGirl)]);

    expect(stats.curve[0]).toStrictEqual({ label: "0", count: 1 });
  });

  test("leaves cards with no mana value yet off the curve and the average", () => {
    const unsynced = card({ name: "Unsynced", type_line: "Instant", cmc: null });

    const stats = deckStats([entry(unsynced, 3), entry(bolt)]);

    expect(stats.curve.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(1);
    expect(stats.averageManaValue).toBe(1);
  });

  test("has no average when the deck is all lands", () => {
    expect(deckStats([entry(mountain, 20)]).averageManaValue).toBeNull();
    expect(deckStats([]).averageManaValue).toBeNull();
  });

  test("counts pips per copy", () => {
    const stats = deckStats([entry(bolt, 4), entry(counterspell, 2)]);

    expect(stats.pips).toStrictEqual({ W: 0, U: 4, B: 0, R: 4, G: 0, C: 0 });
  });

  test("uses the front face's cost for double-faced cards", () => {
    const delver = card({
      name: "Delver of Secrets // Insectile Aberration",
      cmc: 1,
      type_line: "Creature — Human Wizard // Creature — Human Insect",
      card_faces: [{ mana_cost: "{U}" }, { mana_cost: "" }],
    });

    expect(deckStats([entry(delver, 4)]).pips.U).toBe(4);
  });

  test("counts lands and the colors they make", () => {
    const stats = deckStats([entry(mountain, 8), entry(steamVents, 4), entry(bolt, 4)]);

    expect(stats.lands).toBe(12);
    expect(stats.sources).toStrictEqual({ W: 0, U: 4, B: 0, R: 12, G: 0, C: 0 });
    expect(stats.types.lands).toBe(12);
    expect(stats.types.instants).toBe(4);
  });

  test("counts copies per deck section, the commander board included", () => {
    const stats = deckStats([entry(emrakul, 1, "commander"), entry(bolt, 2), entry(emrakul, 1, "side")]);

    expect(stats.types.creatures).toBe(1);
    expect(stats.types.instants).toBe(2);
    expect(stats.types.other).toBe(0);
  });

  test("takes color identity from the commanders when there are some", () => {
    const commander = card({ name: "Niv-Mizzet, Parun", type_line: "Legendary Creature — Dragon Wizard", color_identity: ["U", "R"] });

    const stats = deckStats([entry(commander, 1, "commander"), entry(mountain, 5)]);

    expect(stats.colorIdentity).toStrictEqual(["U", "R"]);
  });

  test("takes color identity from every deck card otherwise, in WUBRG order", () => {
    const stats = deckStats([entry(bolt), entry(counterspell), entry(emrakul, 1, "side")]);

    expect(stats.colorIdentity).toStrictEqual(["U", "R"]);
  });

  test("ignores rows with a count of zero", () => {
    const stats = deckStats([entry(bolt, 0), entry(emrakul, 0, "side")]);

    expect(stats.totalCards).toBe(0);
    expect(stats.sideboardCards).toBe(0);
    expect(stats.unpriced).toBe(0);
  });
});

describe("countPips", () => {
  test("counts plain, hybrid, phyrexian and colorless symbols", () => {
    expect(countPips("{2}{W}{W}")).toStrictEqual({ W: 2, U: 0, B: 0, R: 0, G: 0, C: 0 });
    expect(countPips("{W/U}{2/B}{G/P}{R/G/P}{C}")).toStrictEqual({ W: 1, U: 1, B: 1, R: 1, G: 2, C: 1 });
  });

  test("skips generic, X and snow symbols", () => {
    expect(countPips("{X}{X}{S}{10}")).toStrictEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
  });

  test("counts both halves of a split card", () => {
    expect(countPips("{1}{R} // {2}{U}")).toMatchObject({ R: 1, U: 1 });
  });
});

describe("landColors", () => {
  const colors = (oracle_text: string, identity?: string[]) =>
    Array.from(landColors({ oracle_text }, identity)).sort();

  test("reads the symbols after Add", () => {
    expect(colors("{T}: Add {G}.")).toStrictEqual(["G"]);
    expect(colors("{T}: Add {C}.\n{T}, Pay 1 life: Add {W} or {B}.")).toStrictEqual(["B", "C", "W"]);
  });

  test("any color means all five", () => {
    expect(colors("{T}: Add one mana of any color.")).toStrictEqual(["B", "G", "R", "U", "W"]);
  });

  test("the commander's identity narrows any color to the deck's colors", () => {
    expect(colors("{T}: Add one mana of any color in your commander's color identity.", ["U", "R"])).toStrictEqual(["R", "U"]);
  });

  test("a fetch land makes the colors of the land types it finds", () => {
    expect(
      colors("{T}, Pay 1 life, Sacrifice Flooded Strand: Search your library for a Plains or Island card, put it onto the battlefield, then shuffle."),
    ).toStrictEqual(["U", "W"]);
  });

  test("reads the back face of a modal land", () => {
    const result = landColors({
      oracle_text: null,
      card_faces: [{ oracle_text: "Destroy target artifact." }, { oracle_text: "As this enters, you may pay 3 life.\n{T}: Add {W}." }],
    });

    expect(Array.from(result)).toStrictEqual(["W"]);
  });

  test("makes nothing for lands it can't read", () => {
    expect(colors("{T}, Sacrifice Evolving Wilds: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.")).toStrictEqual([]);
    expect(colors("")).toStrictEqual([]);
  });
});

describe("curveSummary", () => {
  test("lists the buckets that have cards", () => {
    const { curve } = deckStats([entry(bolt, 4), entry(emrakul)]);

    expect(curveSummary(curve)).toBe("Mana curve. 1 mana: 4, 7+ mana: 1");
  });

  test("says so when there are no spells", () => {
    expect(curveSummary(deckStats([]).curve)).toBe("Mana curve. No spells yet");
  });
});

describe("missingCost", () => {
  test("prices missing copies at the cheapest priced printing in the deck", () => {
    const cheapBolt = { ...bolt, id: "bolt-cheap", price: usd("0.50") };
    const cards = [entry(bolt, 2), entry(cheapBolt, 1)];

    const result = missingCost([{ cardIds: [bolt.id, "bolt-cheap"], missing: 3 }], cards);

    expect(result).toStrictEqual({ cents: 150, unpriced: 0 });
  });

  test("skips cards you already own and counts ones with no price", () => {
    const noPrice = card({ name: "Fresh Card" });

    const result = missingCost(
      [
        { cardIds: [bolt.id], missing: 0 },
        { cardIds: [noPrice.id], missing: 1 },
        { cardIds: [counterspell.id], missing: 2 },
      ],
      [entry(bolt), entry(noPrice), entry(counterspell, 2)],
    );

    expect(result).toStrictEqual({ cents: 150, unpriced: 1 });
  });
});
