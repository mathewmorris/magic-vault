/**
 * Which way up is the flattened card, from the picture alone? On nearly
 * every Magic card the text box (a pale panel of rules text) fills the lower
 * third and the art the upper half, so the lower band is mostly bright and
 * the upper one isn't. Upside down it's the other way round.
 *
 * "Bright" is against the card's own range (10th to 90th percentile), so a
 * dim webcam, a dark frame or a sleeve's tint all read the same. Measured on
 * Mat's frames: the text box side is 77-88% bright on every card, the art
 * side 15-51%.
 *
 * When neither band is clearly a text box this says it can't tell (null),
 * and the scanner reads both ways round as before (see ./orientation.ts).
 * That's what happens for full-art tokens and lands, and for cards meant to
 * be read more than one way: flip cards (a text box at each end), split and
 * aftermath cards (halves side by side, or one half turned), sagas and
 * classes (text down one side). Those are never turned on this cue alone.
 */

import { rotate180 } from "./geometry";
import type { RgbaImage } from "./preprocess";

/** The text box band, as fractions of the card's height (upright). */
const TEXT_BAND: readonly [number, number] = [0.62, 0.88];
/** The art band, mirrored: where the text box sits on an upside-down card. */
const ART_BAND: readonly [number, number] = [0.12, 0.38];
/** Columns sampled, as fractions of the width: inside the frame's sides. */
const COLUMNS: readonly [number, number] = [0.12, 0.88];
/** A pixel is bright above this far up the card's own 10th-90th percentile range. */
const BRIGHT_AT = 0.6;
/** The text box side must be at least this bright. */
const TEXT_BOX_MIN = 0.7;
/** And this much brighter than the other side. */
const MIN_GAP = 0.25;

export type UprightRead = {
  /** 0 when it looks right side up, 180 when upside down, null when it can't tell. */
  turn: 0 | 180 | null;
  /** Share of bright pixels in the lower band and the upper band, 0 to 1. */
  lower: number;
  upper: number;
};

function lumaAt(image: RgbaImage, x: number, y: number): number {
  const i = (y * image.width + x) * 4;
  return 0.299 * image.data[i]! + 0.587 * image.data[i + 1]! + 0.114 * image.data[i + 2]!;
}

function lumas(image: RgbaImage, [from, to]: readonly [number, number]): number[] {
  const step = Math.max(1, Math.floor(image.width / 64));
  const out: number[] = [];
  const x0 = Math.floor(COLUMNS[0] * image.width);
  const x1 = Math.ceil(COLUMNS[1] * image.width);
  for (let y = Math.floor(from * image.height); y < Math.min(image.height, to * image.height); y += step)
    for (let x = x0; x < Math.min(image.width, x1); x += step) out.push(lumaAt(image, x, y));
  return out;
}

/** Which way up the flattened (portrait) card looks. */
export function readUpright(card: RgbaImage): UprightRead {
  const all = lumas(card, [0.05, 0.95]).sort((a, b) => a - b);
  if (all.length < 16) return { turn: null, lower: 0, upper: 0 };
  const p10 = all[Math.floor(all.length * 0.1)]!;
  const p90 = all[Math.floor(all.length * 0.9)]!;
  const threshold = p10 + BRIGHT_AT * (p90 - p10);
  const bright = (values: number[]) => (values.length ? values.filter((v) => v > threshold).length / values.length : 0);
  const lower = bright(lumas(card, TEXT_BAND));
  const upper = bright(lumas(card, ART_BAND));
  const round = (v: number) => Math.round(v * 100) / 100;
  let turn: 0 | 180 | null = null;
  if (p90 - p10 >= 12) {
    if (lower >= TEXT_BOX_MIN && lower - upper >= MIN_GAP) turn = 0;
    else if (upper >= TEXT_BOX_MIN && upper - lower >= MIN_GAP) turn = 180;
  }
  return { turn, lower: round(lower), upper: round(upper) };
}

/** The card turned right side up when it clearly looks upside down, else as it is. */
export function turnUpright(card: RgbaImage): { card: RgbaImage; read: UprightRead } {
  const read = readUpright(card);
  return { card: read.turn === 180 ? rotate180(card) : card, read };
}
