/**
 * Two checks on an outline the detector found: is there a card inside it,
 * and how card-shaped is it.
 *
 * Every card face is busy: art, a text box, a name bar, a border. A blank
 * sheet of paper, a table top or a book cover's plain back is not, and the
 * edge search happily outlines those too (Mat's paper sheet locked at
 * "opencv 0.65" with no card down, and got snapped). So the inside of an
 * outline needs some detail: the average brightness change between
 * neighbouring pixels on the flattened card. On Mat's frames the blank sheet
 * measured about 2 and every card face 22 to 28; knobs.CARD_MIN_DETAIL sits
 * well between them.
 *
 * The shape fit is what the debug label shows next to the detector's own
 * score: 1.00 for an outline with square corners and a card's 63 x 88 shape,
 * allowing for the slight slant a webcam over the table gives, falling to 0
 * as the corners or the shape drift from a card's.
 *
 * Pure TypeScript on RgbaImage.
 */

import { interiorAngles, quadSides, warpQuad, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";
import { CARD_ASPECT } from "./squareCard";

/** The card is flattened to this size (portrait or landscape, as found) to measure. */
const DETAIL_SHORT = 63;
const DETAIL_LONG = 88;

/**
 * Average brightness change between neighbouring pixels inside the outline,
 * flattened to a small card and leaving out a margin for the border and the
 * table just past it. 0 is perfectly flat.
 */
export function cardDetail(image: RgbaImage, quad: Quad): number {
  const { horizontal, vertical } = quadSides(quad);
  const landscape = horizontal > vertical;
  const w = landscape ? DETAIL_LONG : DETAIL_SHORT;
  const h = landscape ? DETAIL_SHORT : DETAIL_LONG;
  let card: RgbaImage;
  try {
    card = warpQuad(image, quad, w, h);
  } catch {
    return 0;
  }
  const luma = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 0.299 * card.data[i]! + 0.587 * card.data[i + 1]! + 0.114 * card.data[i + 2]!;
  };
  const mx = Math.round(w * 0.08);
  const my = Math.round(h * 0.08);
  let total = 0;
  let count = 0;
  for (let y = my; y < h - my - 1; y++) {
    for (let x = mx; x < w - mx - 1; x++) {
      const v = luma(x, y);
      total += Math.abs(luma(x + 1, y) - v) + Math.abs(luma(x, y + 1) - v);
      count++;
    }
  }
  return count ? total / count : 0;
}

/** Corners within this many degrees of square, and a shape within this fraction of a card's, count in full... */
const FIT_ANGLE_FREE = 6;
const FIT_ASPECT_FREE = 0.08;
/** ...and the fit reaches 0 this far past them. */
const FIT_ANGLE_SPAN = 24;
const FIT_ASPECT_SPAN = 0.3;

/** How card-shaped an outline is, 0 to 1 (see the top of this file). */
export function cardShapeFit(quad: Quad): number {
  const angles = interiorAngles(quad);
  const worstAngle = Math.max(...angles.map((a) => Math.abs(a - 90)));
  const { horizontal, vertical } = quadSides(quad);
  const short = Math.min(horizontal, vertical);
  if (!(short > 0) || angles.some((a) => !Number.isFinite(a))) return 0;
  const aspectOff = Math.abs(Math.max(horizontal, vertical) / short / CARD_ASPECT - 1);
  const angleFit = 1 - Math.max(0, worstAngle - FIT_ANGLE_FREE) / FIT_ANGLE_SPAN;
  const aspectFit = 1 - Math.max(0, aspectOff - FIT_ASPECT_FREE) / FIT_ASPECT_SPAN;
  return Math.max(0, Math.min(1, angleFit, aspectFit));
}
