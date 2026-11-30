/**
 * Grow an outline that found a card's inner frame out to the card's edge.
 *
 * A black-bordered card on a dark playmat barely has an outer edge: the
 * border and the mat are nearly the same brightness, so edge search finds
 * the next rectangle in instead, where the coloured frame meets the border.
 * That outline is card-shaped but about 5% short on each side, and the
 * bottom line (set, number, year) is printed on the border, so it gets cut.
 *
 * The tell is the band just outside the outline: a card's border is one flat
 * colour, darker than the frame inside it, while a mat or table is textured.
 * When that band is clearly darker than the inside and much smoother than
 * what lies past it, on all four sides, the outline is the inner frame, and
 * this grows it by the border's width. Anything else comes back unchanged.
 *
 * Pure TypeScript on RgbaImage, unit tested on a real frame.
 */

import { applyHomography, homography, isPlausibleCardQuad, type Point, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";

/**
 * How far the inner frame sits from the card's edge, as a fraction of the
 * inner frame's width (left and right) and height (top and bottom). Measured
 * on black-bordered cards: about 5% of the card's width and 4.5% of its height.
 */
export const BORDER_X = 0.056;
export const BORDER_Y = 0.05;

/** The band must be at least this much darker (0 to 255) than just inside... */
const MIN_DARKER_THAN_INSIDE = 30;
/** ...and its texture at most this fraction of the texture past it... */
const MAX_TEXTURE_RATIO = 0.6;
/** What lies past it must have at least this much texture to tell them apart. */
const MIN_BEYOND_TEXTURE = 6;
/** ...or, where the picture ends before the card's edge does, at most this. */
const MAX_FLAT_TEXTURE = 8;
/** Sides that must be compared with what lies past them (not cut off by the picture). */
const MIN_COMPARED_SIDES = 2;

type Band = { mean: number; texture: number };

function luma(image: RgbaImage, p: Point): number {
  const x = Math.min(image.width - 1, Math.max(0, Math.round(p.x - 0.5)));
  const y = Math.min(image.height - 1, Math.max(0, Math.round(p.y - 0.5)));
  const i = (y * image.width + x) * 4;
  return 0.299 * image.data[i]! + 0.587 * image.data[i + 1]! + 0.114 * image.data[i + 2]!;
}

function inFrame(image: RgbaImage, p: Point): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < image.width && p.y < image.height;
}

/**
 * Brightness and texture of a band along one side, between two offsets
 * outside the outline (card units: 1 = the inner frame's width or height).
 * Texture is the mean difference between neighbouring samples along the side.
 * Null when too much of the band is off the picture.
 */
export function band(image: RgbaImage, toFrame: number[], side: number, from: number, to: number): Band | null {
  const samples: number[][] = [];
  const steps = 48;
  const depths = 4;
  let missing = 0;
  for (let d = 0; d < depths; d++) {
    const off = from + ((to - from) * (d + 0.5)) / depths;
    const row: number[] = [];
    for (let k = 0; k < steps; k++) {
      // Keep off the corners, which are rounded.
      const t = 0.15 + (0.7 * k) / (steps - 1);
      const unit =
        side === 0 ? { x: t, y: -off } : side === 1 ? { x: 1 + off, y: t } : side === 2 ? { x: t, y: 1 + off } : { x: -off, y: t };
      const p = applyHomography(toFrame, unit);
      if (!inFrame(image, p)) {
        missing++;
        continue;
      }
      row.push(luma(image, p));
    }
    samples.push(row);
  }
  if (missing > steps * depths * 0.2) return null;
  let sum = 0;
  let count = 0;
  let texture = 0;
  let pairs = 0;
  for (const row of samples) {
    for (let k = 0; k < row.length; k++) {
      sum += row[k]!;
      count++;
      if (k > 0) {
        texture += Math.abs(row[k]! - row[k - 1]!);
        pairs++;
      }
    }
  }
  return count && pairs ? { mean: sum / count, texture: texture / pairs } : null;
}

/** The quad grown out by the border, or `quad` itself when it already is the card's edge. */
export function growToOuterBorder(frame: RgbaImage, quad: Quad): Quad {
  const unit: Quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  let toFrame: number[];
  try {
    toFrame = homography(unit, quad);
  } catch {
    return quad;
  }
  let compared = 0;
  for (let side = 0; side < 4; side++) {
    const across = side % 2 === 0 ? BORDER_Y : BORDER_X;
    // Just inside the outline, the border (just outside it, short of the
    // card's edge) and past the card's edge.
    const inside = band(frame, toFrame, side, -across * 0.75, -across * 0.15);
    const border = band(frame, toFrame, side, across * 0.15, across * 0.75);
    const beyond = band(frame, toFrame, side, across * 1.4, across * 2.4);
    if (!inside || !border) return quad;
    if (inside.mean - border.mean < MIN_DARKER_THAN_INSIDE) return quad;
    if (beyond) {
      if (beyond.texture < MIN_BEYOND_TEXTURE) return quad;
      if (border.texture > beyond.texture * MAX_TEXTURE_RATIO) return quad;
      compared++;
    } else if (border.texture > MAX_FLAT_TEXTURE) {
      return quad;
    }
  }
  if (compared < MIN_COMPARED_SIDES) return quad;
  const grown = [
    { x: -BORDER_X, y: -BORDER_Y },
    { x: 1 + BORDER_X, y: -BORDER_Y },
    { x: 1 + BORDER_X, y: 1 + BORDER_Y },
    { x: -BORDER_X, y: 1 + BORDER_Y },
  ].map((p) => applyHomography(toFrame, p)) as Quad;
  return isPlausibleCardQuad(grown, frame.width, frame.height) ? grown : quad;
}
