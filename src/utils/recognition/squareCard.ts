/**
 * Square a card outline up: every Magic card is the same rectangle, 63 x 88
 * mm with square corners, whatever is printed on it. A camera over a card
 * on the table sees that rectangle almost as it is, so an outline with one
 * corner pulled in (the corner model guessing a corner inside the name bar,
 * say) is wrong, and the crop cuts off the name and the corners.
 *
 * This fits the smallest rectangle around the outline (its sides follow
 * whichever side of the outline gives the tightest box, which is a side the
 * pulled-in corner didn't bend), snaps that rectangle's sides to the card's
 * real edges (./refineQuad), squares it again, and, when its shape is close
 * to a card's, widens it to a card's exact shape. From each of those
 * rectangles the sides are snapped once more, which follows the slight slant
 * a webcam gives (kept only while every corner stays within a few degrees of
 * square). Each try is scored by how
 * strongly its sides sit on brightness edges in the picture, and the square
 * one wins unless the outline as found fits the edges clearly better
 * (knobs.SQUARE_CARD_PREFERENCE). An outline that already has near-square
 * corners is left as it is, which also keeps a card held at a real slant,
 * whose true outline is a trapezoid, as it was.
 *
 * Pure TypeScript on RgbaImage, unit tested on Mat's own frame.
 */

import { interiorAngles, isPlausibleCardQuad, orderCorners, type Point, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";
import { refineQuad } from "./refineQuad";
import { knobs } from "./scoringConfig";

/** A Magic card's long side over its short side: 88 mm / 63 mm. */
export const CARD_ASPECT = 88 / 63;
/** Shapes within this fraction of a card's are widened to exactly a card's. */
const ASPECT_SNAP = 0.12;
/** A settled outline keeps every corner within this many degrees of square. */
const SETTLED_MAX_TILT = 6;

function nearlySquare(quad: Quad): boolean {
  return interiorAngles(quad).every((a) => Math.abs(a - 90) <= SETTLED_MAX_TILT);
}

/** Samples along each side when scoring how well an outline sits on edges. */
const EDGE_SAMPLES = 24;

function luma(image: RgbaImage, x: number, y: number): number | null {
  const px = Math.round(x - 0.5);
  const py = Math.round(y - 0.5);
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null;
  const i = (py * image.width + px) * 4;
  return 0.299 * image.data[i]! + 0.587 * image.data[i + 1]! + 0.114 * image.data[i + 2]!;
}

/**
 * The smallest-area rectangle around a quad (one of its sides lies along a
 * side of the quad), as TL, TR, BR, BL.
 */
export function minAreaRect(quad: Quad): Quad {
  let best: { area: number; corners: Point[] } | null = null;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const v = { x: -u.y, y: u.x };
    const us = quad.map((p) => p.x * u.x + p.y * u.y);
    const vs = quad.map((p) => p.x * v.x + p.y * v.y);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const area = (u1 - u0) * (v1 - v0);
    if (best && area >= best.area) continue;
    const at = (s: number, t: number) => ({ x: u.x * s + v.x * t, y: u.y * s + v.y * t });
    best = { area, corners: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)] };
  }
  return best ? orderCorners(best.corners) : quad;
}

/**
 * A rectangle (TL, TR, BR, BL) widened about its middle so its long side
 * over its short side is exactly a card's. Only ever grows, so nothing that
 * was inside is cut. Null when its shape is too far from a card's to be one.
 */
export function toCardAspect(rect: Quad): Quad | null {
  const [tl, tr, br, bl] = rect;
  const width = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const height = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  if (width === 0 || height === 0) return null;
  const aspect = height / width;
  if (Math.abs(aspect - CARD_ASPECT) > ASPECT_SNAP * CARD_ASPECT) return null;
  const scaleX = aspect > CARD_ASPECT ? aspect / CARD_ASPECT : 1;
  const scaleY = aspect < CARD_ASPECT ? CARD_ASPECT / aspect : 1;
  const cx = (tl.x + tr.x + br.x + bl.x) / 4;
  const cy = (tl.y + tr.y + br.y + bl.y) / 4;
  const ux = { x: (tr.x - tl.x) / width, y: (tr.y - tl.y) / width };
  const uy = { x: (bl.x - tl.x) / height, y: (bl.y - tl.y) / height };
  const hw = (width * scaleX) / 2;
  const hh = (height * scaleY) / 2;
  const at = (sx: number, sy: number) => ({
    x: cx + ux.x * sx * hw + uy.x * sy * hh,
    y: cy + ux.y * sx * hw + uy.y * sy * hh,
  });
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

/**
 * How strongly a quad's sides sit on brightness edges: for points along each
 * side, the brightness difference just outside against just inside, the
 * median per side, averaged over the sides. A side cutting through the card
 * (or through the table past it) scores low; one on the card's edge high.
 * 0 when a side is mostly off the picture.
 */
export function edgeSupport(image: RgbaImage, quad: Quad): number {
  const cx = quad.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = quad.reduce((sum, p) => sum + p.y, 0) / 4;
  const short = Math.min(
    Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y),
    Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y),
  );
  const reach = Math.max(2, short * 0.012);
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) return 0;
    let n = { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if ((mid.x - cx) * n.x + (mid.y - cy) * n.y < 0) n = { x: -n.x, y: -n.y };
    const steps: number[] = [];
    for (let k = 0; k < EDGE_SAMPLES; k++) {
      const t = 0.08 + (0.84 * k) / (EDGE_SAMPLES - 1);
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const outside = luma(image, p.x + n.x * reach, p.y + n.y * reach);
      const inside = luma(image, p.x - n.x * reach, p.y - n.y * reach);
      if (outside !== null && inside !== null) steps.push(Math.abs(outside - inside));
    }
    if (steps.length < EDGE_SAMPLES / 2) return 0;
    steps.sort((x, y) => x - y);
    total += steps[Math.floor(steps.length / 2)]!;
  }
  return total / 4;
}

export type SquaredCard = {
  quad: Quad;
  /** Whether the square outline was used. */
  squared: boolean;
  /** Edge scores, for the debug view: the outline as found, and the best square one. */
  found: number;
  square: number;
};

/**
 * The card's outline as a true card rectangle when that fits the picture
 * about as well as (or better than) the outline as found. See the top of
 * this file.
 */
export function squareCard(image: RgbaImage, quad: Quad): SquaredCard {
  const found = edgeSupport(image, quad);
  // Already square-cornered: nothing to fix, and the tries below cost about
  // a tenth of a second a frame, which the live view can't spare.
  if (nearlySquare(quad)) return { quad, squared: false, found, square: found };
  const inFrame = (q: Quad) =>
    isPlausibleCardQuad(q, image.width, image.height) &&
    q.every((p) => p.x >= -1 && p.y >= -1 && p.x <= image.width + 1 && p.y <= image.height + 1);

  const tries: Quad[] = [];
  const rect = minAreaRect(quad);
  tries.push(rect);
  const snapped = minAreaRect(refineQuad(image, rect));
  tries.push(snapped);
  for (const r of [rect, snapped]) {
    const card = toCardAspect(r);
    if (card) tries.push(card);
  }
  // From a rectangle the sides start next to the card's real edges, so
  // snapping them again finds a slight camera slant that a rectangle can't
  // follow. Kept only while every corner stays near square.
  for (const r of [...tries]) {
    const settled = refineQuad(image, r);
    if (nearlySquare(settled)) tries.push(settled);
  }

  let best: { quad: Quad; score: number } | null = null;
  for (const q of tries) {
    if (!inFrame(q)) continue;
    const score = edgeSupport(image, q);
    if (!best || score > best.score) best = { quad: q, score };
  }
  if (!best) return { quad, squared: false, found, square: 0 };
  // A skewed outline gives way to anything that fits about as well.
  const squared = best.score >= found * knobs.SQUARE_CARD_PREFERENCE;
  return { quad: squared ? best.quad : quad, squared, found, square: best.score };
}
