import { FIT_FEATURES, fitCue, fitScorecard, trainingScans } from "./fitScorecard";
import type { LoggedCandidate, ScanLogEntry } from "./scanLog";

const cand = (id: string, cues: LoggedCandidate["cues"], similarity: number | null = null): LoggedCandidate => ({
  id,
  name: "Goblin Grenade",
  printing: id,
  score: 0,
  similarity,
  cues,
});

function entry(chosen: string, candidates: LoggedCandidate[], extra: Partial<ScanLogEntry> = {}): ScanLogEntry {
  return { at: "", how: "picked", chosen, confident: false, candidates, ...extra };
}

describe("trainingScans", () => {
  test("skips undone scans, single candidates and a kept card that isn't listed", () => {
    const two = [cand("a", {}), cand("b", {})];
    const scans = trainingScans([
      entry("a", two),
      entry("a", two, { undone: true }),
      entry("a", [cand("a", {})]),
      entry("z", two),
    ]);
    expect(scans).toHaveLength(1);
    expect(scans[0]!.rows[0]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("fitScorecard", () => {
  test("a cue that always points at the kept card gets a big weight, one that never helps stays near 0", () => {
    // The year always fits the card kept; the name fits both equally.
    const entries = Array.from({ length: 40 }, (_, i) =>
      entry(i % 2 ? "a" : "b", [
        cand("a", { name: 0.9, year: i % 2 ? 0.49 : -0.25 }),
        cand("b", { name: 0.9, year: i % 2 ? -0.25 : 0.49 }),
      ]),
    );
    const fit = fitScorecard(entries);
    expect(fit.scans).toBe(40);
    expect(fit.weights.year).toBeGreaterThan(2);
    expect(Math.abs(fit.weights.name)).toBeLessThan(0.01);
    expect(fit.fittedRight).toBe(40);
    // The scanner's own top card (first listed) was right half the time.
    expect(fit.scorecardRight).toBe(20);
    expect(fit.calibration.reduce((sum, b) => sum + b.scans, 0)).toBe(40);
  });

  test("no usable scans: all weights 0", () => {
    expect(fitScorecard([]).weights.image).toBe(0);
  });

  test("a scan marked not listed in the Teach view doesn't count", () => {
    const two = [cand("a", {}), cand("b", {})];
    expect(trainingScans([entry("a", two, { notListed: true })])).toHaveLength(0);
  });
});

describe("fitCue (one cue at a time)", () => {
  test("a handful of scans where the year told printings apart already gives it weight", () => {
    // Arrange: 6 scans where only the year differs, and 20 where nothing was read.
    const yearScans = Array.from({ length: 6 }, () =>
      entry("a", [cand("a", { year: 0.49 }), cand("b", { year: -0.25 }), cand("c", {})]),
    );
    const blank = Array.from({ length: 20 }, () => entry("a", [cand("a", {}), cand("b", {})]));
    const scans = trainingScans([...yearScans, ...blank]);
    // Act
    const year = fitCue(scans, "year");
    const name = fitCue(scans, "name");
    // Assert
    expect(year).toMatchObject({ feature: "year", scans: 6, pointedRight: 6, tied: 0, pointedWrong: 0 });
    expect(year.weight).toBeGreaterThan(1);
    expect(name).toMatchObject({ scans: 0, weight: 0 });
  });

  test("counts ties and the wrong way round; a cue pointing the wrong way gets a negative weight", () => {
    const scans = trainingScans([
      entry("a", [cand("a", { symbol: 0.5 }), cand("b", { symbol: 0.5 }), cand("c", { symbol: 0 })]),
      entry("a", [cand("a", { symbol: -0.5 }), cand("b", { symbol: 0.8 })]),
      entry("a", [cand("a", { symbol: -0.5 }), cand("b", { symbol: 0.8 })]),
      entry("a", [cand("a", { symbol: -0.5 }), cand("b", { symbol: 0.8 })]),
    ]);
    const symbol = fitCue(scans, "symbol");
    expect(symbol).toMatchObject({ scans: 4, pointedRight: 0, tied: 1, pointedWrong: 3 });
    expect(symbol.weight).toBeLessThan(0);
  });

  test("fitScorecard reports every cue and every part", () => {
    // Arrange
    const facts = { set: "m12", number: "140" };
    const entries = [
      entry("a", [{ ...cand("a", { collector: 0.9 }), facts }, cand("b", { collector: -1 })], {
        reads: { set: "m12", number: "140" },
      }),
      entry("a", [{ ...cand("a", { collector: 0.9 }), facts }, cand("b", { collector: -1 })], {
        reads: { set: "m12", number: "14" },
      }),
    ];
    // Act
    const fit = fitScorecard(entries, { iterations: 50 });
    // Assert
    expect(fit.perCue.map((c) => c.feature)).toEqual([...FIT_FEATURES]);
    expect(fit.perCue.find((c) => c.feature === "collector")).toMatchObject({ scans: 2, pointedRight: 2 });
    expect(fit.perPart.find((p) => p.part === "set")).toMatchObject({ right: 2, wrong: 0 });
    expect(fit.perPart.find((p) => p.part === "number")).toMatchObject({ right: 1, wrong: 1 });
  });
});
