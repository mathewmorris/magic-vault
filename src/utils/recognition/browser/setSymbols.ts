"use client";

/**
 * Each set's symbol as a mask to compare with the card's (../setSymbol.ts):
 * the SVG from /api/set-symbol/{code}, drawn on a canvas, its ink as the
 * mask. Kept for the page's life, so each set is fetched and drawn once.
 */

import { fillHoles, normalizeSymbol, type SymbolReference } from "../setSymbol";
import { releaseCanvas } from "./frame";

/** Draw the symbol this big before scaling it down, so thin parts survive. */
const DRAW_SIZE = 128;

const cache = new Map<string, Promise<SymbolReference | null>>();

/** The SVG's width over height, from its viewBox or size; 1 when it gives neither. */
export function svgAspect(svg: string): number {
  const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg);
  const w = Number(box?.[1]);
  const h = Number(box?.[2]);
  return w > 0 && h > 0 ? w / h : 1;
}

/**
 * An SVG's ink (alpha over half) as a filled, normalised mask, and the
 * drawing itself, to draw again at the size a card's symbol was read.
 */
export async function rasterizeSymbol(svg: string): Promise<SymbolReference | null> {
  const aspect = svgAspect(svg);
  const width = Math.max(1, Math.round(aspect >= 1 ? DRAW_SIZE : DRAW_SIZE * aspect));
  const height = Math.max(1, Math.round(aspect >= 1 ? DRAW_SIZE / aspect : DRAW_SIZE));
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image(width, height);
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    releaseCanvas(canvas);
    const mask = new Uint8Array(width * height);
    const alpha = new Uint8Array(width * height);
    for (let k = 0; k < mask.length; k++) {
      alpha[k] = data[k * 4 + 3]!;
      mask[k] = alpha[k]! > 127 ? 1 : 0;
    }
    const filled = normalizeSymbol(fillHoles(mask, width, height), width, height);
    return filled ? { mask: filled, art: { width, height, alpha } } : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One set's symbol, or null when it has none or it didn't load (a later call tries again). */
export function loadSetSymbol(code: string): Promise<SymbolReference | null> {
  const key = code.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = fetch(`/api/set-symbol/${encodeURIComponent(key)}`)
    .then(async (response) => {
      if (!response.ok) {
        if (response.status !== 404) cache.delete(key);
        return null;
      }
      return rasterizeSymbol(await response.text());
    })
    .catch((error: unknown) => {
      cache.delete(key);
      console.warn(`Set symbol for ${key} didn't load`, error);
      return null;
    });
  cache.set(key, promise);
  return promise;
}

/** Several sets' symbols at once, by set code. */
export async function loadSetSymbols(codes: string[]): Promise<Record<string, SymbolReference | null>> {
  const masks = await Promise.all(codes.map((code) => loadSetSymbol(code)));
  return Object.fromEntries(codes.map((code, i) => [code, masks[i] ?? null]));
}
