import { fitScorecard, trainingScans } from "./fitScorecard";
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
});
