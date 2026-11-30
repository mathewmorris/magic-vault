/**
 * Find the card inside a coloured sleeve.
 *
 * A sleeved card's outer edge is the sleeve's: a few millimetres bigger than
 * the card all round, in the sleeve's colour, often with glare off the
 * plastic. The detector outlines that, and everything after it (the crop,
 * where the name and the set symbol should be) is off by the sleeve.
 *
 * Inside the outline, a coloured sleeve shows as a band of strong colour
 * (Mat's blue sleeves: colourfulness 100 to 160) that ends where the card's
 * own border starts, black or white, with little colour (20 to 50). On
 * Mat's frames that step comes 2 to 4% of the way in. This looks for that
 * step on each side, and when at least 3 sides show it, moves those sides in
 * to the card's edge (a side that didn't show it moves in by the others'
 * average).
 *
 * An unsleeved card's band there is its own black or white border, which
 * has little colour, so it's left alone. A black or clear sleeve shows no
 * coloured band, so it's left alone too: the outline is then at most a few
 * percent big, which costs little.
 *
 * Pure TypeScript on RgbaImage, tested on Mat's frames.
 */

import { applyHomography, homography, isPlausibleCardQuad, type Point, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";

/** How far in (fraction of the card's width or height) to look for the card's edge. */
const SEARCH_FROM = 0.012;
const SEARCH_TO = 0.07;
const STEP = 0.0025;
/** The band must be at least this colourful (max minus min channel, 0 to 255) to be a sleeve... */
const MIN_SLEEVE_COLOUR = 55;
/** ...and the card's edge inside it at least this much less colourful. */
const MIN_COLOUR_DROP = 35;
/** Sides that must show the step. */
const MIN_SIDES = 3;

type Look = { luma: number; colour: number };

function look(frame: RgbaImage, toFrame: number[], side: number, depth: number): Look | null {
  let luma = 0;
  let colour = 0;
  let n = 0;
  for (let k = 0; k < 24; k++) {
    // Keep off the corners, which are rounded.
    const t = 0.2 + (0.6 * k) / 23;
    const unit =
      side === 0 ? { x: t, y: depth } : side === 1 ? { x: 1 - depth, y: t } : side === 2 ? { x: t, y: 1 - depth } : { x: depth, y: t };
    const p = applyHomography(toFrame, unit);
    const x = Math.round(p.x - 0.5);
    const y = Math.round(p.y - 0.5);
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
    const i = (y * frame.width + x) * 4;
    const r = frame.data[i]!;
    const g = frame.data[i + 1]!;
    const b = frame.data[i + 2]!;
    luma += 0.299 * r + 0.587 * g + 0.114 * b;
    colour += Math.max(r, g, b) - Math.min(r, g, b);
    n++;
  }
  return n >= 12 ? { luma: luma / n, colour: colour / n } : null;
}

/** How far in the card's edge is on one side, or null when no sleeve shows there. */
export function sleeveDepth(frame: RgbaImage, toFrame: number[], side: number): number | null {
  const looks: { depth: number; look: Look }[] = [];
  for (let depth = SEARCH_FROM; depth <= SEARCH_TO + 1e-9; depth += STEP) {
    const l = look(frame, toFrame, side, depth);
    if (!l) return null;
    looks.push({ depth, look: l });
  }
  let best: { depth: number; drop: number } | null = null;
  // The step between looks i and i + 1, comparing two looks either side.
  for (let i = 1; i < looks.length - 2; i++) {
    const before = (looks[i - 1]!.look.colour + looks[i]!.look.colour) / 2;
    const after = (looks[i + 1]!.look.colour + looks[i + 2]!.look.colour) / 2;
    const drop = before - after;
    if (!best || drop > best.drop) best = { depth: (looks[i]!.depth + looks[i + 1]!.depth) / 2, drop };
  }
  if (!best || best.drop < MIN_COLOUR_DROP) return null;
  // Everything from the outline in to the step must be sleeve-coloured.
  const band = looks.filter((l) => l.depth < best!.depth - STEP);
  if (band.length === 0 || band.some((l) => l.look.colour < MIN_SLEEVE_COLOUR)) return null;
  return best.depth;
}

/** The card's outline inside a coloured sleeve, or `quad` itself when there's no sleeve to see. */
export function stripSleeve(frame: RgbaImage, quad: Quad): Quad {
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
  const depths = [0, 1, 2, 3].map((side) => sleeveDepth(frame, toFrame, side));
  const found = depths.filter((d): d is number => d !== null);
  if (found.length < MIN_SIDES) return quad;
  const mean = found.reduce((sum, d) => sum + d, 0) / found.length;
  const [top, right, bottom, left] = depths.map((d) => d ?? mean) as [number, number, number, number];
  const inner = [
    { x: left, y: top },
    { x: 1 - right, y: top },
    { x: 1 - right, y: 1 - bottom },
    { x: left, y: 1 - bottom },
  ].map((p: Point) => applyHomography(toFrame, p)) as Quad;
  return isPlausibleCardQuad(inner, frame.width, frame.height) ? inner : quad;
}
