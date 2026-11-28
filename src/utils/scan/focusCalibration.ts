/**
 * Focus calibration for a camera that stays put, like a desktop webcam on a
 * stand: find the sharpest lens position once, hold it there, and remember
 * it for this camera so autofocus never hunts in the middle of a scan.
 *
 * Finding it is a sweep: step the lens across its range, measure how sharp
 * the picture is at each stop, then look closer around the best one. The
 * peak is refined by fitting a parabola through it and its two neighbours.
 *
 * Pure TypeScript (storage aside), unit tested. The camera calls are in
 * ./cameraFocus.ts and the panel in ~/components/scan/FocusCalibration.tsx.
 */

import type { FocusRange } from "./cameraFocus";

/** One stop of a sweep: where the lens was and how sharp the picture looked. */
export type FocusSample = { distance: number; sharpness: number };

/** A camera's saved focus. */
export type SavedFocus = { distance: number; sharpness: number | null; savedAt: string };

/** localStorage, per camera: the lens position isn't private and only matters on this device. */
export const FOCUS_KEY_PREFIX = "magic-vault:scan:focus:";

/** Stops in the first pass across the whole range. */
export const COARSE_STOPS = 11;
/** Stops in the second pass, around the best of the first. */
export const FINE_STOPS = 7;

function snap(value: number, range: FocusRange): number {
  const stepped = range.min + Math.round((value - range.min) / range.step) * range.step;
  const clamped = Math.min(range.max, Math.max(range.min, stepped));
  // Floating point steps (0.02 and so on) leave long tails; keep 4 places.
  return Math.round(clamped * 10_000) / 10_000;
}

function unique(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

/** The first pass: evenly across the whole range, ends included, on the camera's steps. */
export function coarsePlan(range: FocusRange, stops = COARSE_STOPS): number[] {
  const n = Math.max(2, stops);
  return unique(Array.from({ length: n }, (_, i) => snap(range.min + ((range.max - range.min) * i) / (n - 1), range)));
}

/**
 * The second pass: between the neighbours of the first pass's best stop, so
 * a peak that fell between two coarse stops is found.
 */
export function finePlan(range: FocusRange, best: number, coarseGap: number, stops = FINE_STOPS): number[] {
  const n = Math.max(2, stops);
  const from = Math.max(range.min, best - coarseGap);
  const to = Math.min(range.max, best + coarseGap);
  return unique(Array.from({ length: n }, (_, i) => snap(from + ((to - from) * i) / (n - 1), range)));
}

/**
 * The sharpest lens position. Where the best stop has a neighbour on each
 * side, the vertex of the parabola through the three is taken (kept between
 * the neighbours). Null with no usable samples.
 */
export function bestDistance(samples: readonly FocusSample[]): number | null {
  const usable = samples.filter((s) => Number.isFinite(s.distance) && Number.isFinite(s.sharpness));
  if (usable.length === 0) return null;
  // Several looks at one stop: keep the sharpest.
  const byDistance = new Map<number, number>();
  for (const s of usable) byDistance.set(s.distance, Math.max(byDistance.get(s.distance) ?? -Infinity, s.sharpness));
  const points = [...byDistance.entries()].map(([distance, sharpness]) => ({ distance, sharpness }));
  points.sort((a, b) => a.distance - b.distance);
  let i = 0;
  for (let k = 1; k < points.length; k++) if (points[k]!.sharpness > points[i]!.sharpness) i = k;
  const mid = points[i]!;
  const left = points[i - 1];
  const right = points[i + 1];
  if (!left || !right) return mid.distance;
  // Vertex of the parabola through three points (not necessarily evenly spaced).
  const x1 = left.distance;
  const x2 = mid.distance;
  const x3 = right.distance;
  const y1 = left.sharpness;
  const y2 = mid.sharpness;
  const y3 = right.sharpness;
  const denominator = (x1 - x2) * (x1 - x3) * (x2 - x3);
  if (denominator === 0) return mid.distance;
  const a = (x3 * (y2 - y1) + x2 * (y1 - y3) + x1 * (y3 - y2)) / denominator;
  const b = (x3 * x3 * (y1 - y2) + x2 * x2 * (y3 - y1) + x1 * x1 * (y2 - y3)) / denominator;
  if (a >= 0) return mid.distance;
  const vertex = -b / (2 * a);
  return Math.min(x3, Math.max(x1, vertex));
}

/** The lens position, snapped to the camera's steps. */
export function snapToRange(distance: number, range: FocusRange): number {
  return snap(distance, range);
}

// ---------------------------------------------------------------------------
// The live meter

/**
 * A steadier reading of a noisy sharpness score, plus the best seen since it
 * was last reset, so the meter can show how close the picture is to its best.
 */
export class SharpnessMeter {
  private smoothed: number | null = null;
  private best = 0;

  constructor(private readonly weight = 0.4) {}

  push(value: number): number | null {
    if (!Number.isFinite(value) || value < 0) return this.smoothed;
    this.smoothed = this.smoothed === null ? value : this.smoothed + this.weight * (value - this.smoothed);
    this.best = Math.max(this.best, this.smoothed);
    return this.smoothed;
  }

  get value(): number | null {
    return this.smoothed;
  }

  get peak(): number {
    return this.best;
  }

  /** 0..1: the smoothed reading against the best seen. */
  get fraction(): number {
    return this.smoothed === null || this.best <= 0 ? 0 : Math.min(1, this.smoothed / this.best);
  }

  reset(): void {
    this.smoothed = null;
    this.best = 0;
  }
}

// ---------------------------------------------------------------------------
// Storage

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadFocus(camera: string): SavedFocus | null {
  try {
    const raw = storage()?.getItem(FOCUS_KEY_PREFIX + camera);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedFocus>;
    if (typeof parsed.distance !== "number" || !Number.isFinite(parsed.distance)) return null;
    return {
      distance: parsed.distance,
      sharpness: typeof parsed.sharpness === "number" ? parsed.sharpness : null,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
    };
  } catch {
    return null;
  }
}

export function saveFocus(camera: string, distance: number, sharpness: number | null, now = new Date()): SavedFocus {
  const saved: SavedFocus = { distance, sharpness, savedAt: now.toISOString() };
  try {
    storage()?.setItem(FOCUS_KEY_PREFIX + camera, JSON.stringify(saved));
  } catch {
    // Private mode or full storage: it still works for this visit.
  }
  return saved;
}

export function forgetFocus(camera: string): void {
  try {
    storage()?.removeItem(FOCUS_KEY_PREFIX + camera);
  } catch {
    // Nothing to forget.
  }
}
