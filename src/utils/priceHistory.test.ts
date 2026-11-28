import { finishHistory, isoDay, printingPrices, todayUtc, withToday } from "./price";
import { formatAxisUsd, formatLongDay, formatShortDay, niceTicks, unionDays, valueAt } from "./chart";

describe("printingPrices", () => {
  test("gives each finish the printing comes in, with its price or null", () => {
    expect(printingPrices({ usd: "1.25", usd_foil: null }, ["nonfoil", "foil"])).toStrictEqual([
      { finish: "nonfoil", cents: 125 },
      { finish: "foil", cents: null },
    ]);
  });

  test("without a finishes list, uses the finishes that have a price", () => {
    expect(printingPrices({ usd: null, usd_etched: "3.10" }, null)).toStrictEqual([
      { finish: "etched", cents: 310 },
    ]);
  });

  test("with nothing to go on, shows non-foil with no price", () => {
    expect(printingPrices(null, null)).toStrictEqual([{ finish: "nonfoil", cents: null }]);
  });
});

describe("finishHistory", () => {
  const rows = [
    { day: "2026-12-01", usd: 150, usdFoil: 400, usdEtched: null },
    { day: "2026-12-03", usd: 175, usdFoil: null, usdEtched: null },
  ];

  test("picks one finish's points and skips days it has no price", () => {
    expect(finishHistory(rows, "nonfoil")).toStrictEqual([
      { day: "2026-12-01", cents: 150 },
      { day: "2026-12-03", cents: 175 },
    ]);
    expect(finishHistory(rows, "foil")).toStrictEqual([{ day: "2026-12-01", cents: 400 }]);
    expect(finishHistory(rows, "etched")).toStrictEqual([]);
  });
});

describe("days", () => {
  test("reads a DATE column and today in UTC", () => {
    expect(isoDay(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12-01");
    expect(todayUtc(new Date("2026-12-01T23:30:00-06:00"))).toBe("2026-12-02");
  });

  test("formats days for axes and tooltips", () => {
    expect(formatShortDay("2026-12-01")).toBe("Dec 1");
    expect(formatLongDay("2026-12-01")).toBe("Dec 1, 2026");
  });
});

describe("withToday", () => {
  const points = [{ day: "2026-12-01", cents: 150 }];

  test("adds today's live price after the stored history", () => {
    expect(withToday(points, 160, "2026-12-02")).toStrictEqual([...points, { day: "2026-12-02", cents: 160 }]);
  });

  test("leaves the history alone when today is stored already or there's no price", () => {
    expect(withToday(points, 160, "2026-12-01")).toStrictEqual(points);
    expect(withToday(points, null, "2026-12-02")).toStrictEqual(points);
  });
});

describe("chart helpers", () => {
  test("unionDays merges and sorts every series' days", () => {
    expect(
      unionDays([
        [{ day: "2026-12-03", cents: 1 }],
        [
          { day: "2026-12-01", cents: 1 },
          { day: "2026-12-03", cents: 2 },
        ],
      ]),
    ).toStrictEqual(["2026-12-01", "2026-12-03"]);
  });

  test("valueAt carries a step series forward and keeps a line series exact", () => {
    const points = [
      { day: "2026-12-01", cents: 150 },
      { day: "2026-12-03", cents: 175 },
    ];
    expect(valueAt(points, "2026-12-02", true)).toBe(150);
    expect(valueAt(points, "2026-12-02", false)).toBeNull();
    expect(valueAt(points, "2026-11-30", true)).toBeNull();
    expect(valueAt(points, "2026-12-03", false)).toBe(175);
  });

  test("niceTicks covers the range with round steps", () => {
    expect(niceTicks(130, 1510)).toStrictEqual([0, 500, 1000, 1500, 2000]);
    const flat = niceTicks(500, 500);
    expect(flat[0]).toBeLessThan(500);
    expect(flat[flat.length - 1]).toBeGreaterThan(500);
  });

  test("formatAxisUsd keeps labels short", () => {
    expect(formatAxisUsd(25)).toBe("$0.25");
    expect(formatAxisUsd(1200)).toBe("$12");
    expect(formatAxisUsd(120000)).toBe("$1.2k");
    expect(formatAxisUsd(2500000)).toBe("$25k");
  });
});
