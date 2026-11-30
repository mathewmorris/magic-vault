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

/**
 * Coarse on purpose: a held card's outline wobbles by a few pixels from tick
 * to tick, and on a 12x16 grid that wobble alone could look like another card.
 */
export const SIGNATURE_WIDTH = 6;
export const SIGNATURE_HEIGHT = 8;
/** Warp this many times bigger, then average down, so a pixel of jitter doesn't change the signature. */
const OVERSAMPLE = 8;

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
 * At or above this, it's a different card. One card held still with its
 * outline wobbling and its focus changing usually comes in under 0.3, now and
 * then just over 0.45; another card is around 0.6 or more. So one look over
 * the line isn't enough: see SwapWatch.
 */
export const SWAP_SIGNATURE_DISTANCE = 0.45;

/** Looks in a row past SWAP_SIGNATURE_DISTANCE before it counts as a new card. */
export const SWAP_LOOKS = 3;

/**
 * Once the card has been out of sight or moved since the capture (a hand
 * swapping it), a smaller difference is enough. Cards of one deck can look a
 * lot alike: Mat's green elves (Imperious Perfect, Immaculate Magistrate,
 * Wood Elves) are 0.35 to 0.46 apart, under SWAP_SIGNATURE_DISTANCE, while
 * one card's outline wobbling by 8 px stays under 0.28.
 */
export const DISTURBED_SWAP_DISTANCE = 0.32;
export const DISTURBED_SWAP_LOOKS = 2;

/**
 * Watches the card in view after a capture and says when it's been replaced.
 *
 * A single look past the line is usually the outline wobbling or the lens
 * refocusing, and treating it as a new card rescans the card in hand over
 * and over. So it takes SWAP_LOOKS looks in a row. Looks that clearly match
 * become the new reference, so slow changes (light, a tilt) don't pile up.
 */
export class SwapWatch {
  private reference: Float32Array | null = null;
  private strikes = 0;
  private disturbed = false;

  constructor(
    private readonly looks = SWAP_LOOKS,
    private readonly distance = SWAP_SIGNATURE_DISTANCE,
  ) {}

  /** Start watching from this capture (null stops watching). */
  reset(signature: Float32Array | null): void {
    this.reference = signature;
    this.strikes = 0;
    this.disturbed = false;
  }

  /** The card was out of sight or moved since the capture: a hand may have swapped it. */
  disturb(): void {
    if (this.reference) this.disturbed = true;
  }

  /** One live look. True once the card has looked different `looks` times in a row. */
  check(signature: Float32Array | null): boolean {
    if (!this.reference || !signature) return false;
    const distance = signatureDistance(this.reference, signature);
    const line = this.disturbed ? Math.min(this.distance, DISTURBED_SWAP_DISTANCE) : this.distance;
    const looks = this.disturbed ? Math.min(this.looks, DISTURBED_SWAP_LOOKS) : this.looks;
    if (distance >= line) {
      this.strikes += 1;
      if (this.strikes < looks) return false;
      this.reset(null);
      return true;
    }
    this.strikes = 0;
    if (distance < line / 2) this.reference = signature;
    return false;
  }
}
