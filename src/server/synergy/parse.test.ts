import { edhrecSlug, nameSet, readEdhrecPicks, readSpellbookCombos } from "./parse";

const variant = (id: string, cards: string[], extra: Record<string, unknown> = {}) => ({
  id,
  uses: cards.map((name) => ({ card: { name } })),
  requires: [{ template: { name: "A sacrifice outlet" } }],
  produces: [{ feature: { name: "Infinite mana" } }, { feature: { name: "Win the game" } }],
  description: "Step one.\nStep two.",
  popularity: 100,
  bracketTag: "R",
  legalities: { commander: true, modern: false },
  ...extra,
});

describe("readSpellbookCombos", () => {
  const deck = ["Muldrotha, the Gravetide", "Saffi Eriksdotter", "Fiend Hunter // Back"];

  test("keeps combos in the deck and the ones exactly one card away, most played first", () => {
    const page = {
      results: {
        included: [variant("1-2", ["Saffi Eriksdotter", "Fiend Hunter"], { popularity: 5 }), variant("3-4", ["Muldrotha, the Gravetide", "Saffi Eriksdotter"])],
        almostIncluded: [
          variant("5-6", ["Saffi Eriksdotter", "Dread Return"], { popularity: 7 }),
          variant("7-8", ["Sol Ring", "Dread Return"]),
          variant("9-10", ["Muldrotha, the Gravetide", "Spore Frog"], { popularity: 40 }),
        ],
        almostIncludedByAddingColors: [variant("11-12", ["Saffi Eriksdotter", "Lightning Bolt"])],
      },
    };
    const combos = readSpellbookCombos([page], deck, "commander");
    expect(combos.inDeck.map((c) => c.id)).toEqual(["3-4", "1-2"]);
    expect(combos.inDeck.every((c) => c.missing.length === 0)).toBe(true);
    expect(combos.oneAway.map((c) => c.id)).toEqual(["9-10", "5-6"]);
    expect(combos.oneAway[0]).toMatchObject({
      cards: ["Muldrotha, the Gravetide", "Spore Frog"],
      missing: ["Spore Frog"],
      templates: ["A sacrifice outlet"],
      results: ["Infinite mana", "Win the game"],
      steps: "Step one.\nStep two.",
      bracket: "R",
    });
  });

  test("drops combos not legal in the deck's format and repeats across pages", () => {
    const first = { results: { included: [variant("1-2", ["Saffi Eriksdotter", "Fiend Hunter"])] } };
    const second = { results: { included: [variant("1-2", ["Saffi Eriksdotter", "Fiend Hunter"])] } };
    expect(readSpellbookCombos([first, second], deck, "commander").inDeck).toHaveLength(1);
    expect(readSpellbookCombos([first], deck, "modern").inDeck).toHaveLength(0);
    // A format Commander Spellbook doesn't track keeps them.
    expect(readSpellbookCombos([first], deck, "timeless").inDeck).toHaveLength(1);
  });

  test("survives junk", () => {
    expect(readSpellbookCombos([null, "x", { results: { included: [{}, { id: "1" }] } }], deck, "commander")).toEqual({
      inDeck: [],
      oneAway: [],
    });
  });
});

describe("nameSet", () => {
  test("matches a double-faced card by its whole name or front face", () => {
    const has = nameSet(["Delver of Secrets // Insectile Aberration"]);
    expect(has("delver of secrets")).toBe(true);
    expect(has("Delver of Secrets // Insectile Aberration")).toBe(true);
    expect(has("Insectile Aberration")).toBe(false);
  });
});

describe("readEdhrecPicks", () => {
  const view = (name: string, synergy: number, decks = 50, potential = 100) => ({
    name,
    synergy,
    num_decks: decks,
    potential_decks: potential,
  });
  const page = {
    container: {
      json_dict: {
        cardlists: [
          { tag: "newcards", cardviews: [view("Brand New", 0.9)] },
          { tag: "creatures", cardviews: [view("Low Creature", 0.1), view("High Creature", 0.4)] },
          { tag: "topcards", cardviews: [view("Sol Ring", 0.0, 90), view("Spore Frog", 0.5, 70)] },
          { tag: "highsynergycards", cardviews: [view("Second", 0.5), view("First", 0.6), view("Saffi Eriksdotter", 0.8)] },
        ],
      },
    },
  };

  test("high synergy first in EDHREC's order, then top cards and the rest by synergy, minus the deck and new cards", () => {
    const picks = readEdhrecPicks(page, ["Saffi Eriksdotter", "Sol Ring"]);
    expect(picks.map((p) => p.name)).toEqual(["Second", "First", "Spore Frog", "High Creature", "Low Creature"]);
    expect(picks[2]).toEqual({ name: "Spore Frog", synergy: 0.5, inclusion: 0.7 });
  });

  test("survives junk", () => {
    expect(readEdhrecPicks(null, [])).toEqual([]);
    expect(readEdhrecPicks({ container: { json_dict: { cardlists: [{ cardviews: [{}, null] }] } } }, [])).toEqual([]);
  });
});

describe("edhrecSlug", () => {
  test("matches EDHREC's page names", () => {
    expect(edhrecSlug(["Muldrotha, the Gravetide"])).toBe("muldrotha-the-gravetide");
    expect(edhrecSlug(["Atraxa, Praetors' Voice"])).toBe("atraxa-praetors-voice");
    expect(edhrecSlug(["Lim-Dûl the Necromancer"])).toBe("lim-dul-the-necromancer");
    expect(edhrecSlug(["Esika, God of the Tree // The Prismatic Bridge"])).toBe("esika-god-of-the-tree");
    expect(edhrecSlug(["Tymna the Weaver", "Thrasios, Triton Hero"])).toBe("thrasios-triton-hero-tymna-the-weaver");
    expect(edhrecSlug([])).toBeNull();
  });
});
