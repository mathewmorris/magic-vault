/**
 * Learning the scorecard's weights from logged scans (src/utils/recognition/
 * scanLog.ts). Plain-language version in docs/scanner-scoring.md, "Teaching it".
 *
 * The model is the scorecard itself: each candidate's score is a weighted sum
 * of its cues, and the chance a candidate is the card you kept is its share of
 * exp(score) among that scan's candidates (a "conditional logit", the
 * pick-one-of-these form of logistic regression). Fitting finds the weights
 * that make the cards you actually kept most likely. A cue that's the same
 * for every candidate in a scan (not read at all, say) says nothing about
 * which one it was, and drops out on its own.
 */

import type { ScanLogEntry } from "./scanLog";
import { partReport, type PartScore } from "./teach";

/** The columns: the picture similarity, then each read cue's agreement times quality. */
export const FIT_FEATURES = ["image", "name", "collector", "year", "symbol", "rarity", "border", "foil", "type", "frame"] as const;
export type FitFeature = (typeof FIT_FEATURES)[number];

export type Scan = { rows: number[][]; chosen: number; top: number };

/** The scans that can teach something: kept, not undone, more than one candidate, the kept card among them. */
export function trainingScans(entries: ScanLogEntry[]): Scan[] {
  const scans: Scan[] = [];
  for (const entry of entries) {
    if (entry.undone === true || entry.notListed === true || entry.candidates.length < 2) continue;
    const chosen = entry.candidates.findIndex((c) => c.id === entry.chosen);
    if (chosen < 0) continue;
    const rows = entry.candidates.map((c) =>
      FIT_FEATURES.map((f) => (f === "image" ? (c.similarity ?? 0) : (c.cues[f] ?? 0))),
    );
    scans.push({ rows, chosen, top: 0 });
  }
  return scans;
}

function probabilities(rows: number[][], weights: number[]): number[] {
  const scores = rows.map((row) => row.reduce((sum, x, i) => sum + x * weights[i]!, 0));
  const max = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

export type FitResult = {
  weights: Record<FitFeature, number>;
  /** Scans used. */
  scans: number;
  /** How often the scanner's own top card was the one kept. */
  scorecardRight: number;
  /** How often the fitted weights' top card was the one kept (on the same scans). */
  fittedRight: number;
  /**
   * The fitted chance for its top card, in bands, against how often that top
   * card was right: the line to set "add on its own" at.
   */
  calibration: { from: number; to: number; scans: number; right: number }[];
  /** Each cue on its own, so a few scans where one cue mattered still say something. */
  perCue: CueFit[];
  /** How often each part of the card read right, over every logged scan with its reads. */
  perPart: PartScore[];
};

export type CueFit = {
  feature: FitFeature;
  /** Scans where this cue was read and differed between candidates. */
  scans: number;
  /** ...where the kept card had this cue's highest value, alone. */
  pointedRight: number;
  /** ...where the kept card tied for the highest. */
  tied: number;
  /** ...where another candidate had a higher value: the cue pointed the wrong way. */
  pointedWrong: number;
  /** This cue's weight fitted on its own scans, with only it in the model. */
  weight: number;
};

/**
 * One cue on its own: only the scans where it tells candidates apart, one
 * weight. With one number to learn, ten scans are already a fair hint, where
 * the full fit wants about ten per cue at once.
 */
export function fitCue(
  scans: Scan[],
  feature: FitFeature,
  { iterations = 2000, rate = 0.5, l2 = 0.01 }: { iterations?: number; rate?: number; l2?: number } = {},
): CueFit {
  const i = FIT_FEATURES.indexOf(feature);
  const columns = scans
    .map((scan) => ({ values: scan.rows.map((row) => row[i]!), chosen: scan.chosen }))
    .filter(({ values }) => values.some((v) => v !== values[0]));
  let pointedRight = 0;
  let tied = 0;
  let pointedWrong = 0;
  for (const { values, chosen } of columns) {
    const top = Math.max(...values);
    if (values[chosen]! < top) pointedWrong++;
    else if (values.filter((v) => v === top).length > 1) tied++;
    else pointedRight++;
  }
  let weight = 0;
  if (columns.length > 0) {
    for (let step = 0; step < iterations; step++) {
      let gradient = 0;
      for (const { values, chosen } of columns) {
        const p = probabilities(values.map((v) => [v]), [weight]);
        gradient += values[chosen]! - values.reduce((sum, v, r) => sum + p[r]! * v, 0);
      }
      weight += (rate * (gradient - l2 * weight * columns.length)) / columns.length;
    }
  }
  return { feature, scans: columns.length, pointedRight, tied, pointedWrong, weight };
}

/**
 * Fit by gradient ascent with a little shrinkage toward 0 (`l2`), so a cue
 * seen only a few times can't get a huge weight.
 */
export function fitScorecard(
  entries: ScanLogEntry[],
  { iterations = 3000, rate = 0.5, l2 = 0.01 }: { iterations?: number; rate?: number; l2?: number } = {},
): FitResult {
  const scans = trainingScans(entries);
  const n = FIT_FEATURES.length;
  const weights: number[] = new Array<number>(n).fill(0);
  if (scans.length > 0) {
    for (let step = 0; step < iterations; step++) {
      const gradient: number[] = new Array<number>(n).fill(0);
      for (const scan of scans) {
        const p = probabilities(scan.rows, weights);
        for (let i = 0; i < n; i++) {
          // Kept card's cue minus the expected cue under the current weights.
          let expected = 0;
          scan.rows.forEach((row, r) => (expected += p[r]! * row[i]!));
          gradient[i]! += scan.rows[scan.chosen]![i]! - expected;
        }
      }
      for (let i = 0; i < n; i++) {
        weights[i]! += (rate * (gradient[i]! - l2 * weights[i]! * scans.length)) / scans.length;
      }
    }
  }

  const bands = [0, 0.5, 0.7, 0.9, 0.95, 0.98, 1.0001];
  const calibration = bands.slice(0, -1).map((from, i) => ({ from, to: Math.min(1, bands[i + 1]!), scans: 0, right: 0 }));
  let fittedRight = 0;
  let scorecardRight = 0;
  for (const scan of scans) {
    const p = probabilities(scan.rows, weights);
    const best = p.indexOf(Math.max(...p));
    const right = best === scan.chosen;
    if (right) fittedRight++;
    if (scan.top === scan.chosen) scorecardRight++;
    const band = calibration.find((b, i) => p[best]! >= b.from && (p[best]! < bands[i + 1]!));
    if (band) {
      band.scans++;
      if (right) band.right++;
    }
  }

  return {
    weights: Object.fromEntries(FIT_FEATURES.map((f, i) => [f, weights[i]!])) as Record<FitFeature, number>,
    scans: scans.length,
    scorecardRight,
    fittedRight,
    calibration: calibration.filter((b) => b.scans > 0),
    perCue: FIT_FEATURES.map((feature) => fitCue(scans, feature)),
    perPart: partReport(entries, Infinity).parts,
  };
}
