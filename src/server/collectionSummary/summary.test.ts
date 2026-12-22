import { buildSummary, crossedLevel, type SummaryEntry } from "./summary";

const asOf = new Date("2026-01-10T00:00:00Z");
const entry = (over: Partial<SummaryEntry> & { name: string }): SummaryEntry => ({
  setName: "Test Set",
  finish: "nonfoil",
  count: 1,
  nowCents: 100,
  thenCents: 100,
  ...over,
});
const build = (entries: SummaryEntry[]) => buildSummary({ asOf, totalCents: 5000, cardCount: 7, entries });

describe("buildSummary", () => {
  test("passes the snapshot through and compares with 3 days earlier", () => {
    const result = build([]);
    expect(result).toStrictEqual({
      asOf: "2026-01-10",
      totalCents: 5000,
      cardCount: 7,
      priceChange: { since: "2026-01-07", cents: 0 },
      movers: [],
    });
  });

  test("the change is per copy times count, over entries priced on both days", () => {
    const result = build([
      entry({ name: "A", count: 3, thenCents: 100, nowCents: 150 }),
      entry({ name: "B", count: 1, thenCents: 500, nowCents: 400 }),
    ]);
    expect(result.priceChange.cents).toBe(3 * 50 - 100);
  });

  test("cards added after the earlier day (no price then) are not a gain", () => {
    const result = build([
      entry({ name: "Old", thenCents: 100, nowCents: 110 }),
      entry({ name: "New", count: 4, thenCents: null, nowCents: 9000 }),
    ]);
    expect(result.priceChange.cents).toBe(10);
    expect(result.movers.map((m) => m.name)).toStrictEqual(["Old"]);
  });

  test("an entry with no price today is left out", () => {
    const result = build([entry({ name: "Gone", thenCents: 100, nowCents: null })]);
    expect(result.priceChange.cents).toBe(0);
    expect(result.movers).toStrictEqual([]);
  });

  test("movers are the 3 largest absolute per-copy changes, largest first, no zeros", () => {
    const result = build([
      entry({ name: "Flat", thenCents: 300, nowCents: 300 }),
      entry({ name: "Small", thenCents: 100, nowCents: 120 }),
      entry({ name: "Down", thenCents: 1000, nowCents: 600 }),
      entry({ name: "Up", thenCents: 200, nowCents: 500 }),
      entry({ name: "Big", count: 1, thenCents: 100, nowCents: 900 }),
    ]);
    expect(result.movers.map((m) => [m.name, m.changeCents])).toStrictEqual([
      ["Big", 800],
      ["Down", -400],
      ["Up", 300],
    ]);
  });

  test("the change is per copy, not times the count", () => {
    const [mover] = build([entry({ name: "Many", count: 4, thenCents: 100, nowCents: 200 })]).movers;
    expect(mover).toStrictEqual({
      name: "Many",
      setName: "Test Set",
      finish: "nonfoil",
      count: 4,
      cents: 200,
      changeCents: 100,
      crossedCents: null,
    });
  });

  test("ties keep a steady order", () => {
    const result = build([
      entry({ name: "Zed", thenCents: 100, nowCents: 200 }),
      entry({ name: "Abe", thenCents: 100, nowCents: 200 }),
    ]);
    expect(result.movers.map((m) => m.name)).toStrictEqual(["Abe", "Zed"]);
  });

  test("a mover that passed a $50 level says which", () => {
    const [up] = build([entry({ name: "Up", thenCents: 9500, nowCents: 10500 })]).movers;
    expect(up?.crossedCents).toBe(10000);
    const [down] = build([entry({ name: "Down", thenCents: 10500, nowCents: 9500 })]).movers;
    expect(down?.crossedCents).toBe(10000);
  });
});

describe("crossedLevel", () => {
  test.each([
    [4900, 5100, 5000],
    [5100, 4900, 5000],
    [4000, 12000, 10000],
    [12000, 4000, 5000],
    [4000, 5000, 5000],
    [5000, 4999, 5000],
    [5000, 5100, null],
    [5100, 5000, null],
    [1000, 4900, null],
    [0, 4999, null],
    [7000, 7000, null],
    [100, 200, null],
  ])("from %i to %i -> %p", (from, to, expected) => {
    expect(crossedLevel(from, to)).toBe(expected);
  });
});
