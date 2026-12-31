import {
  collectionStats,
  filterEntries,
  hasFilters,
  NO_FILTERS,
  ownedCounts,
  recentlyAdded,
  sortEntries,
  unitPrice,
  type ViewEntry,
} from "./collectionView";

function entry(
  name: string,
  overrides: Partial<ViewEntry["card"]> = {},
  rest: Partial<Omit<ViewEntry, "card">> = {},
): ViewEntry {
  return {
    card: {
      id: overrides.id ?? name.toLowerCase().replace(/\W+/g, "-"),
      name,
      prices: { usd: "1.00", usd_foil: "3.00" },
      colors: [],
      rarity: "common",
      set: "lea",
      collectorNumber: "1",
      typeLine: "Instant",
      setName: "Limited Edition Alpha",
      ...overrides,
    },
    finish: "nonfoil",
    count: 1,
    addedAt: new Date("2026-11-01T00:00:00Z"),
    ...rest,
  };
}

const bolt = entry(
  "Lightning Bolt",
  { colors: ["R"], rarity: "common", set: "2ed", collectorNumber: "162", prices: { usd: "4.50" } },
  { count: 4, addedAt: new Date("2026-11-03T00:00:00Z") },
);
const elf = entry(
  "Llanowar Elves",
  { colors: ["G"], rarity: "common", typeLine: "Creature — Elf Druid", set: "m19", collectorNumber: "314" },
  { finish: "foil", addedAt: new Date("2026-11-05T00:00:00Z") },
);
const charm = entry(
  "Lim-Dûl's Vault",
  { colors: ["U", "B"], rarity: "uncommon", set: "all", collectorNumber: "12a", prices: null },
  { addedAt: new Date("2026-11-04T00:00:00Z") },
);
const sol = entry(
  "Sol Ring",
  { colors: [], rarity: "mythic", typeLine: "Artifact", set: "2ed", collectorNumber: "12", prices: { usd: "40.00" } },
  { addedAt: "2026-11-02T00:00:00.000Z" },
);
const all = [bolt, elf, charm, sol];
const names = (entries: ViewEntry[]) => entries.map((e) => e.card.name);

describe("unitPrice", () => {
  it("reads the price for the entry's finish", () => {
    expect(unitPrice(bolt)).toBe(450);
    expect(unitPrice(elf)).toBe(300);
    expect(unitPrice(charm)).toBeNull();
  });
});

describe("filterEntries", () => {
  it("keeps everything with no filters", () => {
    expect(filterEntries(all, NO_FILTERS)).toEqual(all);
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  it("filters by card type, and an artifact creature is both", () => {
    const golem = entry("Solemn Simulacrum", { typeLine: "Artifact Creature — Golem" });

    expect(names(filterEntries([...all, golem], { ...NO_FILTERS, type: "artifacts" }))).toEqual([
      "Sol Ring",
      "Solemn Simulacrum",
    ]);
    expect(names(filterEntries([...all, golem], { ...NO_FILTERS, type: "creatures" }))).toEqual([
      "Llanowar Elves",
      "Solemn Simulacrum",
    ]);
    expect(hasFilters({ ...NO_FILTERS, type: "lands" })).toBe(true);
  });

  it("matches every word of the query against name, type and set, ignoring accents", () => {
    expect(names(filterEntries(all, { ...NO_FILTERS, query: "lim-dul" }))).toEqual(["Lim-Dûl's Vault"]);
    expect(names(filterEntries(all, { ...NO_FILTERS, query: "elf druid" }))).toEqual(["Llanowar Elves"]);
    expect(names(filterEntries(all, { ...NO_FILTERS, query: "2ED" }))).toEqual(["Lightning Bolt", "Sol Ring"]);
    expect(hasFilters({ ...NO_FILTERS, query: " x " })).toBe(true);
  });

  it("matches any picked color, with C for colorless and M for multicolor", () => {
    expect(names(filterEntries(all, { ...NO_FILTERS, colors: ["R", "G"] }))).toEqual([
      "Lightning Bolt",
      "Llanowar Elves",
    ]);
    expect(names(filterEntries(all, { ...NO_FILTERS, colors: ["C"] }))).toEqual(["Sol Ring"]);
    expect(names(filterEntries(all, { ...NO_FILTERS, colors: ["M"] }))).toEqual(["Lim-Dûl's Vault"]);
    expect(names(filterEntries(all, { ...NO_FILTERS, colors: ["B"] }))).toEqual(["Lim-Dûl's Vault"]);
  });

  it("filters by rarity and foil", () => {
    expect(names(filterEntries(all, { ...NO_FILTERS, rarities: ["mythic", "uncommon"] }))).toEqual([
      "Lim-Dûl's Vault",
      "Sol Ring",
    ]);
    expect(names(filterEntries(all, { ...NO_FILTERS, foilsOnly: true }))).toEqual(["Llanowar Elves"]);
  });
});

describe("sortEntries", () => {
  it("puts the newest first by default order", () => {
    expect(names(sortEntries(all, "recent"))).toEqual([
      "Llanowar Elves",
      "Lim-Dûl's Vault",
      "Lightning Bolt",
      "Sol Ring",
    ]);
  });

  it("sorts by price high to low with unpriced last", () => {
    expect(names(sortEntries(all, "value"))).toEqual([
      "Sol Ring",
      "Lightning Bolt",
      "Llanowar Elves",
      "Lim-Dûl's Vault",
    ]);
  });

  it("sorts by color in WUBRG order, then multicolor, then colorless", () => {
    expect(names(sortEntries(all, "color"))).toEqual([
      "Lightning Bolt",
      "Llanowar Elves",
      "Lim-Dûl's Vault",
      "Sol Ring",
    ]);
  });

  it("sorts by rarity and breaks ties by name", () => {
    expect(names(sortEntries(all, "rarity"))).toEqual([
      "Sol Ring",
      "Lim-Dûl's Vault",
      "Lightning Bolt",
      "Llanowar Elves",
    ]);
  });

  it("sorts by set then collector number as numbers", () => {
    expect(names(sortEntries(all, "set"))).toEqual([
      "Sol Ring",
      "Lightning Bolt",
      "Lim-Dûl's Vault",
      "Llanowar Elves",
    ]);
  });

  it("sorts by type in the deck page's order, then by name", () => {
    const forest = entry("Forest", { typeLine: "Basic Land — Forest" });
    const shock = entry("Shock", { typeLine: "Instant" });

    expect(names(sortEntries([forest, sol, shock, bolt, elf], "type"))).toEqual([
      "Llanowar Elves",
      "Lightning Bolt",
      "Shock",
      "Sol Ring",
      "Forest",
    ]);
  });

  it("puts lands first, then the rest, by name inside each part", () => {
    const tower = entry("Command Tower", { typeLine: "Land" });
    const forest = entry("Forest", { typeLine: "Basic Land — Forest" });

    expect(names(sortEntries([sol, forest, bolt, tower], "lands"))).toEqual([
      "Command Tower",
      "Forest",
      "Lightning Bolt",
      "Sol Ring",
    ]);
  });

  it("goes by the front face, and keeps land creatures with the creatures, like the deck page", () => {
    const pathway = entry("Barkchannel Pathway // Tidechannel Pathway", { typeLine: "Land // Land" });
    const spell = entry("Bala Ged Recovery // Bala Ged Sanctuary", { typeLine: "Sorcery // Land" });
    const arbor = entry("Dryad Arbor", { typeLine: "Land Creature — Forest Dryad" });

    expect(names(sortEntries([arbor, spell, pathway, entry("No type", { typeLine: null })], "lands"))).toEqual([
      "Barkchannel Pathway // Tidechannel Pathway",
      "Bala Ged Recovery // Bala Ged Sanctuary",
      "Dryad Arbor",
      "No type",
    ]);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...all];
    sortEntries(all, "name");
    expect(all).toEqual(copy);
  });
});

describe("collectionStats", () => {
  it("adds up copies, foils, value, colors and rarities", () => {
    const stats = collectionStats(all);
    expect(stats).toEqual({
      cards: 7,
      distinct: 4,
      foils: 1,
      totalCents: 450 * 4 + 300 + 4000,
      unpriced: 1,
      colors: { W: 0, U: 1, B: 1, R: 4, G: 1, C: 1, M: 1 },
      rarities: { common: 5, uncommon: 1, mythic: 1 },
      topCard: { name: "Sol Ring", cents: 4000 },
    });
  });

  it("is all zeros for an empty collection", () => {
    expect(collectionStats([])).toMatchObject({ cards: 0, distinct: 0, totalCents: 0, topCard: null });
  });
});

describe("recentlyAdded and ownedCounts", () => {
  it("lists the newest few", () => {
    expect(names(recentlyAdded(all, 2))).toEqual(["Llanowar Elves", "Lim-Dûl's Vault"]);
  });

  it("counts copies of each card across finishes", () => {
    const foilBolt = { ...bolt, finish: "foil", count: 1 };
    const counts = ownedCounts([bolt, foilBolt, sol]);
    expect(counts.get(bolt.card.id)).toBe(5);
    expect(counts.get(sol.card.id)).toBe(1);
    expect(counts.get("nope")).toBeUndefined();
  });
});
