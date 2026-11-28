/**
 * A tiny thumbnail of the card in view, to tell when a different card was
 * put down in the same spot.
 *
 * The live tracker re-arms when the card leaves or its outline jumps. Swap
 * one card for another in the same place, fast, and neither happens: the new
 * card was never scanned. So at each capture the scanner keeps the card's
 * signature, and while it waits it compares the card in view with it. A
 * different card (or the same card turned round) looks different enough to
 * scan again; the same card under a hand's shadow doesn't.
 */

import { warpQuad, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";

export const SIGNATURE_WIDTH = 12;
export const SIGNATURE_HEIGHT = 16;
/** Warp this many times bigger, then average down, so a pixel of jitter doesn't change the signature. */
const OVERSAMPLE = 4;

/**
 * The card's grey levels on a SIGNATURE_WIDTH x SIGNATURE_HEIGHT grid,
 * shifted and scaled to mean 0 and spread 1, so a change of light alone
 * barely moves it.
 */
export function cardSignature(frame: RgbaImage, quad: Quad): Float32Array {
  const w = SIGNATURE_WIDTH * OVERSAMPLE;
  const h = SIGNATURE_HEIGHT * OVERSAMPLE;
  const card = warpQuad(frame, quad, w, h);
  const out = new Float32Array(SIGNATURE_WIDTH * SIGNATURE_HEIGHT);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const grey = 0.299 * card.data[i]! + 0.587 * card.data[i + 1]! + 0.114 * card.data[i + 2]!;
      out[Math.floor(y / OVERSAMPLE) * SIGNATURE_WIDTH + Math.floor(x / OVERSAMPLE)]! += grey;
    }
  }
  let mean = 0;
  for (const v of out) mean += v;
  mean /= out.length;
  let spread = 0;
  for (const v of out) spread += (v - mean) ** 2;
  spread = Math.sqrt(spread / out.length) || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! - mean) / spread;
  return out;
}

/** Mean absolute difference of two signatures: 0 the same, about 1 unrelated. */
export function signatureDistance(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}

/**
 * At or above this, it's a different card. Frames of one card held still
 * come in well under it; another card's art is far over it.
 */
export const SWAP_SIGNATURE_DISTANCE = 0.45;
