/**
 * Which set is this? The set symbol on the right end of the type line says.
 *
 * The scanner reads the symbol's outline off the card (readSetSymbolShape in
 * ./colourCues.ts) and compares it with each candidate set's symbol, drawn
 * from Scryfall's SVG (./browser/setSymbols.ts). Only the shape is compared;
 * the colour is the rarity, read separately. Both outlines are filled in
 * (holes count as inside) and scaled to fit the same square, keeping their
 * proportions, so a wide symbol never matches a tall one.
 *
 * The score is overlap over union (IoU) at the best of a few one-pixel
 * shifts, so a warp that's a pixel off doesn't cost the match.
 *
 * Sized (the scanSymbolSized flag): a symbol on a card is about 25 px tall,
 * so its thin gaps blur shut, and it has an outline (black on modern frames,
 * white on old ones) that closes narrow notches. Filling both outlines in
 * and comparing them at 32 px threw most of the shape away: on Mat's own
 * cards the right set came first 1 time in 4. Sized, each set's symbol is
 * drawn at the size it was read, grown by 0 to 2 px for the outline, and
 * compared twice: filled in, and with its holes (the card's holes are the
 * type line showing through, read in colourCues.ts). Right 4 times in 4.
 *
 * Pure TypeScript, unit tested.
 */

import type { SymbolShape } from "./colourCues";
import { knobs } from "./scoringConfig";

/** Side of the square both outlines are scaled into. */
export const SYMBOL_SIZE = 32;

/** A filled outline scaled into SYMBOL_SIZE x SYMBOL_SIZE, centred. */
export type SymbolMask = Uint8Array;

/** A set's symbol as drawn from its SVG: ink coverage 0..255, row by row. */
export type SymbolArt = { width: number; height: number; alpha: Uint8Array };

/** A set's symbol to compare with: its filled outline, and its drawing when there is one. */
export type SymbolReference = { mask: SymbolMask; art?: SymbolArt };

/** How far (px, at the size read) a set's symbol is grown to stand in for its outline. */
export const SYMBOL_GROWS = [0, 1, 2] as const;

/** The filled outline of a reference, whichever kind it is. */
export function referenceMask(reference: SymbolMask | SymbolReference): SymbolMask {
  return reference instanceof Uint8Array ? reference : reference.mask;
}

/** Read off the card: how well each candidate set's symbol fits. */
export type SetSymbolRead = {
  /** Set code (lower case) -> 0..1 overlap with that set's symbol. */
  scores: Record<string, number>;
  /** 0..1: how far to trust the outline read off the card (blocky reads count less). */
  quality: number;
  /** 0..1: how much of its box the read fills. Near 1 is a blob with no shape. */
  fill?: number;
};

/** 0..1: how much of its bounding box a mask fills. */
export function maskFill(mask: SymbolMask): number {
  let on = 0;
  let minX = SYMBOL_SIZE;
  let minY = SYMBOL_SIZE;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < SYMBOL_SIZE; y++) {
    for (let x = 0; x < SYMBOL_SIZE; x++) {
      if (!mask[y * SYMBOL_SIZE + x]) continue;
      on++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return 0;
  return on / ((maxX - minX + 1) * (maxY - minY + 1));
}

/**
 * 0..1: how much shape a read carries. A read that fills its box (the
 * symbol's notches and gaps run together by blur or glare) fits any round
 * or square symbol, so it's trusted less, down to not at all.
 */
export function shapeTrust(fill: number): number {
  const from = knobs.SYMBOL_BLOCKY_FILL;
  const to = Math.max(from + 1e-6, knobs.SYMBOL_SOLID_FILL);
  return Math.min(1, Math.max(0, (to - fill) / (to - from)));
}

/**
 * Fill everything not reachable from the picture's edge through empty pixels,
 * so a ring and a disc are the same shape. In place.
 */
export function fillHoles(mask: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const k = y * width + x;
    if (!mask[k] && !outside[k]) {
      outside[k] = 1;
      stack.push(k);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % width;
    const y = (k - x) / width;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }
  for (let k = 0; k < mask.length; k++) if (!outside[k]) mask[k] = 1;
  return mask;
}

/**
 * Crop a mask to what's set in it and scale it into the square, keeping its
 * proportions. A pixel of the square is set when at least half the area it
 * covers is. Null for an empty mask.
 */
export function normalizeSymbol(mask: Uint8Array, width: number, height: number): SymbolMask | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const scale = SYMBOL_SIZE / Math.max(w, h);
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));
  const offX = Math.floor((SYMBOL_SIZE - outW) / 2);
  const offY = Math.floor((SYMBOL_SIZE - outH) / 2);
  const out = new Uint8Array(SYMBOL_SIZE * SYMBOL_SIZE);
  // Average the source pixels each output pixel covers (sampled on a grid).
  const sub = 4;
  for (let oy = 0; oy < outH; oy++) {
    for (let ox = 0; ox < outW; ox++) {
      let on = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const x = minX + Math.min(w - 1, Math.floor(((ox + (sx + 0.5) / sub) / outW) * w));
          const y = minY + Math.min(h - 1, Math.floor(((oy + (sy + 0.5) / sub) / outH) * h));
          on += mask[y * width + x]!;
        }
      }
      if (on * 2 >= sub * sub) out[(oy + offY) * SYMBOL_SIZE + ox + offX] = 1;
    }
  }
  return out;
}

/** The outline read off the card, ready to compare. */
export function shapeToMask(shape: SymbolShape): SymbolMask | null {
  return normalizeSymbol(fillHoles(Uint8Array.from(shape.mask), shape.width, shape.height), shape.width, shape.height);
}

/** Overlap over union of two masks, the second shifted by (dx, dy). */
function iou(a: SymbolMask, b: SymbolMask, dx: number, dy: number): number {
  let both = 0;
  let either = 0;
  for (let y = 0; y < SYMBOL_SIZE; y++) {
    for (let x = 0; x < SYMBOL_SIZE; x++) {
      const av = a[y * SYMBOL_SIZE + x]!;
      const bx = x - dx;
      const by = y - dy;
      const bv = bx >= 0 && by >= 0 && bx < SYMBOL_SIZE && by < SYMBOL_SIZE ? b[by * SYMBOL_SIZE + bx]! : 0;
      if (av && bv) both++;
      if (av || bv) either++;
    }
  }
  return either ? both / either : 0;
}

/** 0..1: how alike two symbols are, at the best one-pixel shift. */
export function symbolSimilarity(a: SymbolMask, b: SymbolMask): number {
  let best = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) best = Math.max(best, iou(a, b, dx, dy));
  return best;
}

/**
 * A set's drawing at `side` px on its longer side (each pixel set when at
 * least half its area is ink), then grown by `grow` px all round: what the
 * symbol looks like on a card at that size, with an outline that wide.
 */
export function artAt(art: SymbolArt, side: number, grow: number): { mask: Uint8Array; width: number; height: number } {
  const scale = Math.max(1, side) / Math.max(art.width, art.height);
  const w = Math.max(1, Math.round(art.width * scale));
  const h = Math.max(1, Math.round(art.height * scale));
  const width = w + 2 * grow;
  const height = h + 2 * grow;
  let mask = new Uint8Array(width * height);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y / h) * art.height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) / h) * art.height));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x / w) * art.width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) / w) * art.width));
      let sum = 0;
      for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) sum += art.alpha[sy * art.width + sx]!;
      if (sum / ((y1 - y0) * (x1 - x0)) > 127) mask[(y + grow) * width + x + grow] = 1;
    }
  }
  for (let step = 0; step < grow; step++) {
    const next = Uint8Array.from(mask);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!mask[y * width + x]) continue;
        if (x > 0) next[y * width + x - 1] = 1;
        if (x < width - 1) next[y * width + x + 1] = 1;
        if (y > 0) next[(y - 1) * width + x] = 1;
        if (y < height - 1) next[(y + 1) * width + x] = 1;
      }
    }
    mask = next;
  }
  return { mask, width, height };
}

/**
 * 0..1: how well a set's drawing fits the symbol read off the card, drawn at
 * the size it was read (see the top of this file). The filled outlines and,
 * when the read has them, the holes count half each, at the outline width
 * that fits best.
 */
export function sizedSimilarity(shape: SymbolShape, art: SymbolArt): number {
  const filled = shapeToMask(shape);
  if (!filled) return 0;
  const ink = shape.ink ? normalizeSymbol(shape.ink, shape.width, shape.height) : null;
  const side = Math.max(shape.width, shape.height);
  let best = 0;
  for (const grow of SYMBOL_GROWS) {
    if (side - 2 * grow < 4) continue;
    const drawn = artAt(art, side - 2 * grow, grow);
    const reference = normalizeSymbol(fillHoles(Uint8Array.from(drawn.mask), drawn.width, drawn.height), drawn.width, drawn.height);
    if (!reference) continue;
    let score = symbolSimilarity(filled, reference);
    if (ink) {
      const holed = normalizeSymbol(drawn.mask, drawn.width, drawn.height);
      score = (score + (holed ? symbolSimilarity(ink, holed) : 0)) / 2;
    }
    best = Math.max(best, score);
  }
  return best;
}

/**
 * Score the card's symbol against each set's. Sets with no reference are
 * left out. `sized` compares each set drawn at the size read, where its
 * drawing came with it (see the top of this file).
 */
export function scoreSetSymbol(
  shape: SymbolShape,
  references: Record<string, SymbolMask | SymbolReference | null | undefined>,
  { sized = false }: { sized?: boolean } = {},
): SetSymbolRead | null {
  const read = shapeToMask(shape);
  if (!read) return null;
  const scores: Record<string, number> = {};
  for (const [code, reference] of Object.entries(references)) {
    if (!reference) continue;
    const art = reference instanceof Uint8Array ? undefined : reference.art;
    const score = sized && art ? sizedSimilarity(shape, art) : symbolSimilarity(read, referenceMask(reference));
    scores[code.toLowerCase()] = Math.round(score * 1000) / 1000;
  }
  if (!Object.keys(scores).length) return null;
  const fill = Math.round(maskFill(read) * 1000) / 1000;
  return { scores, quality: shape.quality * shapeTrust(fill), fill };
}

/** The candidates' set codes, lower case, each once, in the order given. */
export function candidateSets(cards: readonly { set?: string | null }[], max = 12): string[] {
  const out: string[] = [];
  for (const card of cards) {
    const code = card.set?.trim().toLowerCase();
    if (code && /^[a-z0-9]{2,6}$/.test(code) && !out.includes(code)) out.push(code);
    if (out.length >= max) break;
  }
  return out;
}

/** A mask as hex (SYMBOL_SIZE^2 bits, 256 characters), for the training log. */
export function encodeSymbol(mask: SymbolMask): string {
  let out = "";
  for (let k = 0; k < mask.length; k += 4) {
    out += ((mask[k]! << 3) | (mask[k + 1]! << 2) | (mask[k + 2]! << 1) | mask[k + 3]!).toString(16);
  }
  return out;
}

/** encodeSymbol back to a mask; null for anything that isn't one. */
export function decodeSymbol(hex: string): SymbolMask | null {
  if (hex.length !== (SYMBOL_SIZE * SYMBOL_SIZE) / 4 || !/^[0-9a-f]+$/.test(hex)) return null;
  const mask = new Uint8Array(SYMBOL_SIZE * SYMBOL_SIZE);
  for (let i = 0; i < hex.length; i++) {
    const v = parseInt(hex[i]!, 16);
    for (let b = 0; b < 4; b++) mask[i * 4 + b] = (v >> (3 - b)) & 1;
  }
  return mask;
}
