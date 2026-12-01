import {
  DECK_RUN_GOAL_MS,
  DECK_RUN_TARGET,
  applyRunChanges,
  countPips,
  deckChanges,
  defaultRunDeckName,
  diffCards,
  deckRunStats,
  formatDuration,
  type RunAdd,
  type RunCardInfo,
} from "./deckRun";

const START = 1_700_000_000_000;

function card(id: string, overrides: Partial<RunCardInfo> = {}): RunCardInfo {
  return {
    id,
    name: id,
    mana_cost: "{1}",
    cmc: 1,
    type_line: "Artifact",
    colors: [],
    artist: null,
    rarity: "common",
    finishes: ["nonfoil", "foil"],
    frame_effects: [],
    promo_types: [],
    border_color: "black",
    card_faces: null,
    prices: null,
    ...overrides,
  };
}

const mapOf = (...cards: RunCardInfo[]) => new Map(cards.map((c) => [c.id, c]));

/** `n` adds of `cardId`, one a second from the start. */
const addsOf = (cardId: string, n: number): RunAdd[] =>
  Array.from({ length: n }, (_, i) => ({ cardId, at: START + (i + 1) * 1000 }));

describe("countPips", () => {
  test.each([
    ["{G}{G}{2}", { G: 2 }],
    ["{G/W}", { G: 1, W: 1 }],
    ["{2/G}", { G: 1 }],
    ["{G/P}", { G: 1 }],
    ["{W}{U}{B}{R}{G}", { W: 1, U: 1, B: 1, R: 1, G: 1 }],
    ["{X}{C}{S}{10}", {}],
    ["{r}{r}", { R: 2 }],
  ])("%s", (cost, expected) => {
    // Act
    const pips = countPips(cost);

    // Assert
    expect(pips).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, ...expected });
  });

  test.each([[null], [undefined], [""], ["junk {"], ["}{G"], ["{}{/}"]])(
    "never throws on %p",
    (input) => {
      expect(() => countPips(input)).not.toThrow();
    },
  );
});

describe("deckRunStats", () => {
  describe("pace", () => {
    test("has no pace with one card or under 10 seconds", () => {
      // Arrange
      const cards = mapOf(card("a"));

      // Act
      const oneCard = deckRunStats(addsOf("a", 1), cards, START, START + 60_000);
      const tooSoon = deckRunStats(addsOf("a", 5), cards, START, START + 9_000);

      // Assert
      for (const stats of [oneCard, tooSoon]) {
        expect(stats).toMatchObject({ perMinute: null, projectedMs: null, onPace: null });
      }
      expect(tooSoon.cards).toBe(5);
      expect(tooSoon.elapsedMs).toBe(9_000);
    });

    test("is on pace at 25 cards a minute", () => {
      // Arrange: 25 cards in the first minute projects 100 in 4 minutes.
      const adds = addsOf("a", 25);

      // Act
      const stats = deckRunStats(adds, mapOf(card("a")), START, START + 60_000);

      // Assert
      expect(stats.perMinute).toBe(25);
      expect(stats.projectedMs).toBe(4 * 60_000);
      expect(stats.onPace).toBe(true);
    });

    test("is behind pace at 10 cards a minute", () => {
      // Arrange
      const adds = addsOf("a", 10);

      // Act
      const stats = deckRunStats(adds, mapOf(card("a")), START, START + 60_000);

      // Assert
      expect(stats.perMinute).toBe(10);
      expect(stats.projectedMs).toBe(10 * 60_000);
      expect(stats.onPace).toBe(false);
    });

    test("uses the actual time once the target is reached", () => {
      // Arrange: the 3rd card goes in at 3 s, then the clock keeps running.
      const adds = addsOf("a", 4);

      // Act
      const stats = deckRunStats(adds, mapOf(card("a")), START, START + 20_000, {
        target: 3,
        goalMs: 5_000,
      });

      // Assert
      expect(stats.projectedMs).toBe(3_000);
      expect(stats.onPace).toBe(true);
    });

    test("defaults to a 100 card deck in 5 minutes", () => {
      expect(DECK_RUN_TARGET).toBe(100);
      expect(DECK_RUN_GOAL_MS).toBe(300_000);
    });
  });

  describe("value", () => {
    test("sums default finish prices, counts unpriced and finds the priciest", () => {
      // Arrange
      const cards = mapOf(
        card("bolt", { name: "Lightning Bolt", prices: { usd: "1.50", usd_foil: "9.00" } }),
        card("foilOnly", {
          name: "Foil Thing",
          finishes: ["foil"],
          prices: { usd: null, usd_foil: "12.34" },
        }),
        card("none", { prices: null }),
      );
      const adds: RunAdd[] = [
        { cardId: "bolt", at: START + 1 },
        { cardId: "bolt", at: START + 2 },
        { cardId: "foilOnly", at: START + 3 },
        { cardId: "none", at: START + 4 },
      ];

      // Act
      const stats = deckRunStats(adds, cards, START, START + 1000);

      // Assert
      expect(stats.valueCents).toBe(150 + 150 + 1234);
      expect(stats.unpriced).toBe(1);
      expect(stats.priciest).toEqual({ name: "Foil Thing", cents: 1234 });
    });

    test("has no priciest card when nothing is priced", () => {
      const stats = deckRunStats(addsOf("a", 2), mapOf(card("a")), START, START + 1000);

      expect(stats).toMatchObject({ valueCents: 0, unpriced: 2, priciest: null });
    });
  });

  describe("pips and curve", () => {
    test("counts every copy, skips lands and puts 7+ in the 6+ bucket", () => {
      // Arrange
      const cards = mapOf(
        card("elf", { mana_cost: "{G}", cmc: 1, type_line: "Creature — Elf Druid" }),
        card("forest", { mana_cost: "", cmc: 0, type_line: "Basic Land — Forest" }),
        card("big", { mana_cost: "{5}{G}{G}", cmc: 7, type_line: "Creature — Hydra" }),
        card("six", { mana_cost: "{4}{U/B}{U/B}", cmc: 6, type_line: "Sorcery" }),
        card("sol", { mana_cost: "{1}", cmc: 1, type_line: "Artifact" }),
      );
      const adds = ["elf", "elf", "forest", "big", "six", "sol"].map((cardId, i) => ({
        cardId,
        at: START + i,
      }));

      // Act
      const stats = deckRunStats(adds, cards, START, START + 1000);

      // Assert
      expect(stats.pips).toEqual({ W: 0, U: 2, B: 2, R: 0, G: 4 });
      expect(stats.curve).toEqual([0, 3, 0, 0, 0, 0, 2]);
    });

    test("uses the front face of a DFC for pips and the land check", () => {
      // Arrange
      const mdfcSpell = card("spell", {
        mana_cost: null,
        cmc: 3,
        type_line: "Sorcery // Land",
        card_faces: [
          { mana_cost: "{2}{G}", type_line: "Sorcery" },
          { mana_cost: "", type_line: "Land" },
        ],
      });
      const mdfcLand = card("land", {
        mana_cost: null,
        cmc: 0,
        type_line: "Land // Land",
        card_faces: [
          { mana_cost: "", type_line: "Land" },
          { mana_cost: "", type_line: "Land" },
        ],
      });
      const adds = [
        { cardId: "spell", at: START + 1 },
        { cardId: "land", at: START + 2 },
      ];

      // Act
      const stats = deckRunStats(adds, mapOf(mdfcSpell, mdfcLand), START, START + 1000);

      // Assert
      expect(stats.pips.G).toBe(1);
      expect(stats.curve).toEqual([0, 0, 0, 1, 0, 0, 0]);
    });
  });

  test("orders artists by count, then name", () => {
    // Arrange
    const cards = mapOf(
      card("a", { artist: "Rebecca Guay" }),
      card("b", { artist: "Kev Walker" }),
      card("c", { artist: "John Avon" }),
      card("d", { artist: null }),
    );
    const adds = ["a", "b", "c", "c", "d"].map((cardId, i) => ({ cardId, at: START + i }));

    // Act
    const stats = deckRunStats(adds, cards, START, START + 1000);

    // Assert
    expect(stats.artists).toEqual([
      { name: "John Avon", count: 2 },
      { name: "Kev Walker", count: 1 },
      { name: "Rebecca Guay", count: 1 },
    ]);
  });

  test("counts borderless, showcase, extended and full art copies", () => {
    // Arrange
    const cards = mapOf(
      card("borderless", { border_color: "borderless" }),
      card("showcase", { frame_effects: ["showcase", "legendary"] }),
      card("extended", { frame_effects: ["extendedart"] }),
      card("full", { promo_types: ["fullart"] }),
      card("plain", { frame_effects: ["legendary"] }),
    );
    const adds = ["borderless", "showcase", "showcase", "extended", "full", "plain"].map(
      (cardId, i) => ({ cardId, at: START + i }),
    );

    // Act
    const stats = deckRunStats(adds, cards, START, START + 1000);

    // Assert
    expect(stats.specialArt).toBe(5);
  });

  test("counts cards still loading toward pace only", () => {
    // Arrange
    const cards = mapOf(card("a", { mana_cost: "{W}", artist: "Ann", prices: { usd: "1.00" } }));
    const adds: RunAdd[] = [
      { cardId: "a", at: START + 1000 },
      { cardId: "loading", at: START + 2000 },
      { cardId: "loading", at: START + 3000 },
    ];

    // Act
    const stats = deckRunStats(adds, cards, START, START + 30_000);

    // Assert
    expect(stats.cards).toBe(3);
    expect(stats.perMinute).toBe(6);
    expect(stats).toMatchObject({ valueCents: 100, unpriced: 0, specialArt: 0 });
    expect(stats.pips.W).toBe(1);
    expect(stats.curve).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(stats.artists).toEqual([{ name: "Ann", count: 1 }]);
  });

  test("is all zeros before any card", () => {
    const stats = deckRunStats([], new Map(), START, START + 5000);

    expect(stats).toEqual({
      cards: 0,
      elapsedMs: 5000,
      perMinute: null,
      projectedMs: null,
      onPace: null,
      valueCents: 0,
      unpriced: 0,
      priciest: null,
      pips: { W: 0, U: 0, B: 0, R: 0, G: 0 },
      curve: [0, 0, 0, 0, 0, 0, 0],
      artists: [],
      specialArt: 0,
    });
  });
});

describe("formatDuration", () => {
  test.each([
    [0, "0:00"],
    [7_999, "0:07"],
    [247_000, "4:07"],
    [750_000, "12:30"],
    [3_723_000, "1:02:03"],
    [-5_000, "0:00"],
    [NaN, "0:00"],
  ])("%p ms is %s", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});

describe("diffCards", () => {
  const list = (...ids: string[]) => ids.map((cardId) => ({ cardId }));

  test("a copy added at the end is added", () => {
    // Arrange
    const prev = list("elf", "bolt");

    // Act
    const diff = diffCards(prev, list("elf", "bolt", "elf"));

    // Assert
    expect(diff).toEqual({ added: ["elf"], removed: [] });
  });

  test("a copy taken out of the middle is removed, whatever order the rest is in", () => {
    // Arrange
    const prev = list("elf", "bolt", "elf", "forest");

    // Act
    const diff = diffCards(prev, list("elf", "elf", "forest"));

    // Assert
    expect(diff).toEqual({ added: [], removed: ["bolt"] });
  });

  test("a guess swapped for another card is one out and one in", () => {
    // Arrange
    const prev = list("elf", "bolt-2xm", "forest");

    // Act
    const diff = diffCards(prev, list("elf", "forest", "bolt-m11"));

    // Assert
    expect(diff).toEqual({ added: ["bolt-m11"], removed: ["bolt-2xm"] });
  });

  test("no change is no change", () => {
    expect(diffCards(list("a", "b"), list("a", "b"))).toEqual({ added: [], removed: [] });
  });
});

describe("applyRunChanges", () => {
  test("drops the latest add of a removed card and keeps the others' times", () => {
    // Arrange
    const adds: RunAdd[] = [
      { cardId: "elf", at: 1 },
      { cardId: "bolt", at: 2 },
      { cardId: "elf", at: 3 },
    ];

    // Act
    const next = applyRunChanges(adds, ["forest"], ["elf"], 9);

    // Assert
    expect(next).toEqual([
      { cardId: "elf", at: 1 },
      { cardId: "bolt", at: 2 },
      { cardId: "forest", at: 9 },
    ]);
  });

  test("removing a card that isn't there changes nothing", () => {
    const adds: RunAdd[] = [{ cardId: "elf", at: 1 }];
    expect(applyRunChanges(adds, [], ["bolt"], 9)).toEqual(adds);
  });
});

describe("deckChanges", () => {
  test("adds what the run has that the deck doesn't yet, in scan order", () => {
    // Arrange
    const adds: RunAdd[] = [
      { cardId: "elf", at: 1 },
      { cardId: "bolt", at: 2 },
      { cardId: "elf", at: 3 },
    ];

    // Act
    const changes = deckChanges(new Map([["elf", 1]]), adds);

    // Assert
    expect(changes).toEqual([
      { cardId: "elf", delta: 1 },
      { cardId: "bolt", delta: 1 },
    ]);
  });

  test("takes out copies the run no longer has", () => {
    // Arrange
    const synced = new Map([
      ["elf", 2],
      ["bolt", 1],
    ]);

    // Act
    const changes = deckChanges(synced, [{ cardId: "elf", at: 1 }]);

    // Assert
    expect(changes).toEqual([
      { cardId: "elf", delta: -1 },
      { cardId: "bolt", delta: -1 },
    ]);
  });

  test("nothing to do once they match", () => {
    expect(deckChanges(new Map([["elf", 1]]), [{ cardId: "elf", at: 1 }])).toEqual([]);
  });
});

describe("defaultRunDeckName", () => {
  test("names the run for the day", () => {
    expect(defaultRunDeckName(new Date(2026, 11, 1, 12))).toBe("Deck run, Dec 1");
  });
});
