/**
 * Find the card inside a sleeve.
 *
 * A sleeved card's outer edge is the sleeve's: a millimetre or two bigger
 * than the card all round. The detector outlines that, and everything after
 * it (the crop, where the name and the set symbol should be) is off by the
 * sleeve. This looks just inside the outline, side by side, for where the
 * sleeve stops and the card starts, and moves the outline in to the card.
 *
 * Three kinds of sleeve show three ways:
 *
 *  - **Coloured** (Mat's blue ones): a band of strong colour (colourfulness
 *    100 to 160) that ends where the card's own border starts, black or
 *    white, with little colour (20 to 50). On Mat's frames that step comes
 *    2 to 4% of the way in.
 *  - **Clear**: the band is the table seen through the plastic, so it looks
 *    like what's just outside the outline, then steps to the card's border.
 *  - **Black**: the band is flat and dark, then steps up to a card edge that
 *    isn't black (a white or silver border, a borderless or full-art card).
 *
 * A clear or black sleeve is only a millimetre or two bigger than the card
 * (1 to 3% of its size), while a card's own black border runs 3.5 to 5% in,
 * so those two kinds only look up to `PLAIN_SLEEVE_MAX`, and the sides must
 * agree on how wide the sleeve is in millimetres. That keeps an unsleeved
 * card's border from reading as a sleeve.
 *
 * Not solvable by eye: a black-bordered card in a black sleeve, or in a
 * clear sleeve on a black mat. The card's edge doesn't show, so it's left
 * alone, and the outline is at most a few percent big, which costs little.
 *
 * Glare: shine off the plastic blows pixels out to white in streaks. Those
 * are left out of every look, and each look takes the middle value of its
 * samples rather than the average, so a streak across a band doesn't move it.
 *
 * Pure TypeScript on RgbaImage, tested on Mat's frames.
 */

import { applyHomography, homography, isPlausibleCardQuad, type Point, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";
import { refineQuad } from "./refineQuad";

/** How far in (fraction of the card's width or height) to look for the card's edge. */
const SEARCH_FROM = 0.012;
const SEARCH_TO = 0.07;
const STEP = 0.0025;
/** The band must be at least this colourful (max minus min channel, 0 to 255) to be a coloured sleeve... */
const MIN_SLEEVE_COLOUR = 55;
/** ...and the card's edge inside it at least this much less colourful. */
const MIN_COLOUR_DROP = 35;
/** Sides that must show the step. */
const MIN_SIDES = 3;

/** A clear or black sleeve can be snug, so look for its edge from this far in. */
const PLAIN_SEARCH_FROM = 0.004;
/** A clear or black sleeve's edge is at most this far in (a card's own black border runs 3.5% or more). */
export const PLAIN_SLEEVE_MAX = 0.03;
/** The step from a clear or black sleeve to the card, in brightness (0 to 255). */
const MIN_PLAIN_STEP = 35;
/** A clear sleeve's band is within this much (brightness and colourfulness) of what's just outside. */
const CLEAR_MATCH = 20;
/** A black sleeve's band is at most this bright... */
const BLACK_MAX_LUMA = 50;
/** ...and this colourful. */
const BLACK_MAX_COLOUR = 30;
/** The sides of a clear or black sleeve must agree on its width to within this many millimetres. */
const MAX_WIDTH_SPREAD_MM = 1.2;
/** A sleeve's size, to turn a fraction of the outline into millimetres. */
const SLEEVE_MM = { x: 66, y: 91 };
/**
 * After a clear or black sleeve is stripped, the outline is snapped onto the
 * card's own edge within this far (a fraction of the card's short side, about
 * 3 px at 430 px wide): the sleeve search moves in steps of a pixel or two,
 * and that much off moves the tiny set and number line enough to misread it.
 * Short of a snug sleeve's own edge, so it can't jump back out to it.
 */
const PLAIN_SNAP = 0.008;
/** A pixel at least this bright in every channel is glare and left out. */
const GLARE = 245;

export type SleeveKind = "coloured" | "clear" | "black";
type Look = { luma: number; colour: number };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A side's band at one depth (negative: outside the outline), glare left out. */
function look(frame: RgbaImage, toFrame: number[], side: number, depth: number): Look | null {
  const lumas: number[] = [];
  const colours: number[] = [];
  let inFrame = 0;
  for (let k = 0; k < 24; k++) {
    // Keep off the corners, which are rounded.
    const t = 0.2 + (0.6 * k) / 23;
    const unit =
      side === 0 ? { x: t, y: depth } : side === 1 ? { x: 1 - depth, y: t } : side === 2 ? { x: t, y: 1 - depth } : { x: depth, y: t };
    const p = applyHomography(toFrame, unit);
    const x = Math.round(p.x - 0.5);
    const y = Math.round(p.y - 0.5);
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
    inFrame++;
    const i = (y * frame.width + x) * 4;
    const r = frame.data[i]!;
    const g = frame.data[i + 1]!;
    const b = frame.data[i + 2]!;
    if (r >= GLARE && g >= GLARE && b >= GLARE) continue;
    lumas.push(0.299 * r + 0.587 * g + 0.114 * b);
    colours.push(Math.max(r, g, b) - Math.min(r, g, b));
  }
  if (inFrame < 12 || lumas.length < 8) return null;
  return { luma: median(lumas), colour: median(colours) };
}

type Found = { depth: number; kind: SleeveKind };

/**
 * Every step between looks: two looks before against two after, with `gap`
 * looks skipped between them so an edge a soft camera blurs over a few
 * pixels still shows as one step.
 */
function steps(looks: { depth: number; look: Look }[], gap = 0) {
  const out: { depth: number; before: Look; after: Look }[] = [];
  for (let i = 1; i + 2 + gap < looks.length; i++) {
    const a = looks[i - 1]!.look;
    const b = looks[i]!.look;
    const c = looks[i + 1 + gap]!.look;
    const d = looks[i + 2 + gap]!.look;
    out.push({
      depth: (looks[i]!.depth + looks[i + 1 + gap]!.depth) / 2,
      before: { luma: (a.luma + b.luma) / 2, colour: (a.colour + b.colour) / 2 },
      after: { luma: (c.luma + d.luma) / 2, colour: (c.colour + d.colour) / 2 },
    });
  }
  return out;
}

/** The middle brightness and colourfulness of a band of looks. */
const middleOf = (band: { look: Look }[]): Look => ({
  luma: median(band.map((l) => l.look.luma)),
  colour: median(band.map((l) => l.look.colour)),
});

export type SleeveOptions = {
  /** Look for clear and black sleeves too, not only coloured ones (the plainSleeves flag). */
  plain?: boolean;
};

/** Where the card's edge is on one side and what sleeve is around it, or null when no sleeve shows there. */
export function findSleeveEdge(frame: RgbaImage, toFrame: number[], side: number, options: SleeveOptions = { plain: true }): Found | null {
  const allLooks: { depth: number; look: Look }[] = [];
  for (let depth = PLAIN_SEARCH_FROM; depth <= SEARCH_TO + 1e-9; depth += STEP) {
    const l = look(frame, toFrame, side, depth);
    if (!l) return null;
    allLooks.push({ depth, look: l });
  }
  // The band stops a little short of the step, since a soft camera blurs the edge over a few pixels.
  const bandOf = (depth: number, from: number, margin: number) =>
    allLooks.filter((l) => l.depth >= from - 1e-9 && l.depth < depth - margin);

  // Coloured: the biggest drop in colour, with sleeve colour all the way out to the outline.
  const colouredLooks = allLooks.filter((l) => l.depth >= SEARCH_FROM - 1e-9);
  let colouredBest: ReturnType<typeof steps>[number] | null = null;
  for (const s of steps(colouredLooks)) {
    if (!colouredBest || s.before.colour - s.after.colour > colouredBest.before.colour - colouredBest.after.colour) colouredBest = s;
  }
  if (colouredBest && colouredBest.before.colour - colouredBest.after.colour >= MIN_COLOUR_DROP) {
    const band = bandOf(colouredBest.depth, SEARCH_FROM, STEP);
    if (band.length > 0 && band.every((l) => l.look.colour >= MIN_SLEEVE_COLOUR)) return { depth: colouredBest.depth, kind: "coloured" };
  }

  if (!options.plain) return null;

  // Clear or black: a step in brightness close to the outline.
  const outside = [look(frame, toFrame, side, -0.012), look(frame, toFrame, side, -0.02)].filter((l): l is Look => l !== null);
  const out = outside.length > 0 ? middleOf(outside.map((look) => ({ look }))) : null;
  let best: { found: Found; size: number } | null = null;
  for (const s of steps(allLooks, 1)) {
    if (s.depth > PLAIN_SLEEVE_MAX) break;
    const size = Math.abs(s.after.luma - s.before.luma);
    if (size < MIN_PLAIN_STEP || (best && size <= best.size)) continue;
    const band = bandOf(s.depth, PLAIN_SEARCH_FROM, 2 * STEP);
    if (band.length === 0) continue;
    // The band's middle look, so the plastic's own bright edge or a streak of glare doesn't spoil it.
    const mid = middleOf(band);
    const black = s.after.luma > s.before.luma && mid.luma <= BLACK_MAX_LUMA && mid.colour <= BLACK_MAX_COLOUR;
    const clear = out !== null && Math.abs(mid.luma - out.luma) <= CLEAR_MATCH && Math.abs(mid.colour - out.colour) <= CLEAR_MATCH;
    if (black) best = { found: { depth: s.depth, kind: "black" }, size };
    else if (clear) best = { found: { depth: s.depth, kind: "clear" }, size };
  }
  return best?.found ?? null;
}

/** How far in the card's edge is on one side, or null when no sleeve shows there. */
export function sleeveDepth(frame: RgbaImage, toFrame: number[], side: number): number | null {
  return findSleeveEdge(frame, toFrame, side)?.depth ?? null;
}

/** The sleeve's width on one side in millimetres, from a fraction of the outline. */
const widthMm = (side: number, depth: number) => depth * (side % 2 === 0 ? SLEEVE_MM.y : SLEEVE_MM.x);

/** Which sleeve was found around the card, and the card's outline inside it. */
export function findInSleeve(frame: RgbaImage, quad: Quad, options: SleeveOptions = { plain: true }): { quad: Quad; kind: SleeveKind | null } {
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
    return { quad, kind: null };
  }
  const found = [0, 1, 2, 3].map((side) => findSleeveEdge(frame, toFrame, side, options));
  const coloured = found.map((f) => (f?.kind === "coloured" ? f.depth : null));
  const plain = found.map((f) => (f && f.kind !== "coloured" ? f.depth : null));
  let depths: (number | null)[] | null = null;
  let kind: SleeveKind | null = null;
  if (coloured.filter((d) => d !== null).length >= MIN_SIDES) {
    depths = coloured;
    kind = "coloured";
  } else if (plain.filter((d) => d !== null).length >= MIN_SIDES) {
    const mm = plain.flatMap((d, side) => (d === null ? [] : [widthMm(side, d)]));
    if (Math.max(...mm) - Math.min(...mm) <= MAX_WIDTH_SPREAD_MM) {
      depths = plain;
      const kinds = found.filter((f) => f && f.kind !== "coloured").map((f) => f!.kind);
      kind = kinds.filter((k) => k === "clear").length >= kinds.length / 2 ? "clear" : "black";
    }
  }
  if (!depths) return { quad, kind: null };
  const known = depths.filter((d): d is number => d !== null);
  const mean = known.reduce((sum, d) => sum + d, 0) / known.length;
  const [top, right, bottom, left] = depths.map((d) => d ?? mean) as [number, number, number, number];
  const inner = [
    { x: left, y: top },
    { x: 1 - right, y: top },
    { x: 1 - right, y: 1 - bottom },
    { x: left, y: 1 - bottom },
  ].map((p: Point) => applyHomography(toFrame, p)) as Quad;
  if (!isPlausibleCardQuad(inner, frame.width, frame.height)) return { quad, kind: null };
  if (kind === "coloured") return { quad: inner, kind };
  return { quad: refineQuad(frame, inner, { searchFraction: PLAIN_SNAP, maxMoveFraction: PLAIN_SNAP }), kind };
}

/** The card's outline inside a sleeve, or `quad` itself when there's no sleeve to see. */
export function stripSleeve(frame: RgbaImage, quad: Quad, options?: SleeveOptions): Quad {
  return findInSleeve(frame, quad, options).quad;
}
