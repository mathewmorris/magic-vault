/**
 * Waiting for the camera to focus before reading the card.
 *
 * Phones refocus when the picture stops moving, which is exactly when the
 * outline holds still and a scan starts. A fixed burst of frames then lands
 * in the middle of the refocus and the text comes out blurred. Instead the
 * scanner samples frames for a moment, scores how sharp the card's part of
 * each frame is, and reads the card once sharpness stops climbing, keeping
 * the sharpest frames.
 */

import { warpQuad, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";

export type Rect = { x: number; y: number; width: number; height: number };

/** The quad's bounding box in a frame of the given size, clamped to it. */
export function quadBounds(quad: Quad, frameWidth: number, frameHeight: number): Rect {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(frameWidth, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(frameHeight, Math.ceil(Math.max(...ys)));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * Variance of the luminance Laplacian inside `rect` (the whole image when
 * omitted), on every `step`th pixel for speed. Only compare scores taken over
 * the same part of the same scene.
 */
export function regionSharpness(image: RgbaImage, rect?: Rect, step = 2): number {
  const { width, height, data } = image;
  const r = rect ?? { x: 0, y: 0, width, height };
  const x0 = Math.max(1, r.x);
  const y0 = Math.max(1, r.y);
  const x1 = Math.min(width - 1, r.x + r.width);
  const y1 = Math.min(height - 1, r.y + r.height);
  const luma = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  };
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const lap = luma(x, y - 1) + luma(x, y + 1) + luma(x - 1, y) + luma(x + 1, y) - 4 * luma(x, y);
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export type FocusOptions = {
  /** Frames to hand on to the reader. */
  keep: number;
  /** Take at least this many samples, so a refocus that starts late is seen. */
  minSamples: number;
  /**
   * Stop once this many samples in a row are all within `tolerance` of the
   * sharpest so far: the picture has settled at its sharpest. A run of
   * blurred samples mid-refocus never counts, however long.
   */
  patience: number;
  /** How far below the best (as a fraction) a sample may be and still count as settled. */
  tolerance: number;
  /** Never take more than this many samples. */
  maxSamples: number;
};

export const DEFAULT_FOCUS: FocusOptions = { keep: 3, minSamples: 4, patience: 3, tolerance: 0.1, maxSamples: 16 };

/**
 * Collects frames while the camera settles. `add` each sample's frame and
 * score; `done` says when to stop; `frames` gives the sharpest `keep` of them
 * in the order they were taken.
 */
export class FocusSampler<T> {
  private readonly opts: FocusOptions;
  private kept: { item: T; score: number; index: number }[] = [];
  private samples = 0;
  private best = -Infinity;
  private recent: number[] = [];

  constructor(opts: Partial<FocusOptions> = {}) {
    this.opts = { ...DEFAULT_FOCUS, ...opts };
  }

  add(item: T, score: number): void {
    const index = this.samples++;
    this.best = Math.max(this.best, score);
    this.recent.push(score);
    if (this.recent.length > this.opts.patience) this.recent.shift();
    this.kept.push({ item, score, index });
    this.kept.sort((a, b) => b.score - a.score);
    // Only the sharpest few are held, so big frames don't pile up.
    this.kept.length = Math.min(this.kept.length, this.opts.keep);
  }

  /** Sharpness has stopped climbing (focus settled), or time's up. */
  done(): boolean {
    if (this.samples >= this.opts.maxSamples) return true;
    if (this.samples < this.opts.minSamples || this.recent.length < this.opts.patience) return false;
    const floor = this.best * (1 - this.opts.tolerance);
    return this.recent.every((score) => score >= floor);
  }

  get count(): number {
    return this.samples;
  }

  get bestScore(): number {
    return this.best;
  }

  frames(): T[] {
    return [...this.kept].sort((a, b) => a.index - b.index).map((k) => k.item);
  }
}

/**
 * The text bands of a flat card (CARD_WIDTH x CARD_HEIGHT): the title bar
 * and the bottom line. Both ends, so an upside-down card gets the same two.
 */
export const TEXT_BANDS = [
  { left: 0.05, top: 0.03, width: 0.9, height: 0.08 },
  { left: 0.05, top: 0.89, width: 0.9, height: 0.08 },
] as const;

/**
 * Spread of brightness that counts as full contrast for a text band: dark
 * letters on a light bar (or light on dark) in good light span about this
 * much between their 2nd and 98th percentile.
 */
export const FULL_CONTRAST_SPREAD = 200;

/**
 * Most a dim or washed-out band's sharpness is scaled up by. Capped, so
 * sensor noise in a dark picture doesn't pass for sharp letters.
 */
export const MAX_CONTRAST_GAIN = 2.5;

/** The 2nd to 98th percentile spread of brightness inside `rect`. */
export function lumaSpread(image: RgbaImage, rect: Rect): number {
  const { width, data } = image;
  const counts = new Uint32Array(256);
  let n = 0;
  const x1 = Math.min(image.width, rect.x + rect.width);
  const y1 = Math.min(image.height, rect.y + rect.height);
  for (let y = Math.max(0, rect.y); y < y1; y++) {
    for (let x = Math.max(0, rect.x); x < x1; x++) {
      const i = (y * width + x) * 4;
      counts[Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)]! += 1;
      n++;
    }
  }
  if (n === 0) return 0;
  const percentile = (p: number) => {
    const target = p * n;
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += counts[v]!;
      if (seen >= target) return v;
    }
    return 255;
  };
  return percentile(0.98) - percentile(0.02);
}

/**
 * How sharp a flat card's text is: the Laplacian variance of the blurrier of
 * its two text bands. Art is busy enough to look sharp when the letters
 * aren't, so only the text counts. On a 488x680 card, about 1,500 is crisp
 * and under 400 the collector line stops reading (see TEXT_SHARPNESS_MIN).
 *
 * Each band is scored as if it had full contrast (up to MAX_CONTRAST_GAIN),
 * so dim light or a washed-out webcam picture isn't mistaken for blur: the
 * Laplacian grows with contrast as much as with focus.
 */
export function textSharpness(card: RgbaImage): number {
  return Math.min(
    ...TEXT_BANDS.map((band) => {
      const rect = {
        x: Math.round(band.left * card.width),
        y: Math.round(band.top * card.height),
        width: Math.round(band.width * card.width),
        height: Math.round(band.height * card.height),
      };
      const spread = lumaSpread(card, rect);
      const gain = spread > 0 ? Math.min(MAX_CONTRAST_GAIN, Math.max(1, FULL_CONTRAST_SPREAD / spread)) : 1;
      return regionSharpness(card, rect, 1) * gain * gain;
    }),
  );
}

/**
 * The text sharpness of the card outlined by `quad` in a camera frame. The
 * card is flattened at no more than its size in the frame: a card lying a
 * little way from the camera covers fewer pixels than CARD_WIDTH, and
 * blowing it up first would smear crisp letters and score them as blurry.
 */
export function cardTextSharpness(
  frame: RgbaImage,
  quad: Quad,
  cardWidth: number,
  cardHeight: number,
): number {
  const across = (Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y) +
    Math.hypot(quad[2].x - quad[3].x, quad[2].y - quad[3].y)) / 2;
  const scale = Math.min(1, across / cardWidth);
  const width = Math.max(24, Math.round(cardWidth * scale));
  const height = Math.max(34, Math.round(cardHeight * scale));
  return textSharpness(warpQuad(frame, quad, width, height));
}
