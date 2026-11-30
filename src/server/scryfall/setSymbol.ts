/**
 * A set's symbol as Scryfall draws it (an SVG), for the scanner to compare
 * with the symbol on a card (src/utils/recognition/setSymbol.ts).
 *
 * Scryfall's /sets/{code} gives the symbol's address on svgs.scryfall.io.
 * Fetched on the server so the browser only ever talks to us, and kept in
 * memory: a set's symbol doesn't change.
 */

import { SCRYFALL_API, SCRYFALL_HEADERS } from "./client";

/** Set codes are 2 to 6 letters and digits (a handful of promo sets are longer, none we scan). */
export const SET_CODE = /^[a-z0-9]{2,6}$/;
const SYMBOL_HOST = "https://svgs.scryfall.io/";
/** Symbols are a few KB; anything much bigger isn't one. */
const MAX_SVG_BYTES = 64 * 1024;
const TIMEOUT_MS = 5_000;
const MAX_CACHED = 1_000;

export type SetSymbolResult = { status: "ok"; svg: string } | { status: "not-found" } | { status: "error" };

const cache = new Map<string, Promise<SetSymbolResult>>();

/** Script, handlers or outside references have no place in a symbol. */
function looksSafe(svg: string): boolean {
  return (
    /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg) &&
    !/<script|<foreignObject|\son[a-z]+\s*=|javascript:|<!ENTITY/i.test(svg) &&
    !/(href|src)\s*=\s*["']\s*(?!#)/i.test(svg)
  );
}

async function load(code: string, fetchImpl: typeof fetch): Promise<SetSymbolResult> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const set = await fetchImpl(`${SCRYFALL_API}/sets/${code}`, { headers: SCRYFALL_HEADERS, signal });
  if (set.status === 404) return { status: "not-found" };
  if (!set.ok) return { status: "error" };
  const body = (await set.json()) as { icon_svg_uri?: unknown };
  const uri = typeof body.icon_svg_uri === "string" ? body.icon_svg_uri : "";
  if (!uri.startsWith(SYMBOL_HOST)) return { status: "not-found" };
  const icon = await fetchImpl(uri, { headers: { ...SCRYFALL_HEADERS, Accept: "image/svg+xml" }, signal });
  if (!icon.ok) return { status: icon.status === 404 ? "not-found" : "error" };
  const svg = await icon.text();
  if (svg.length > MAX_SVG_BYTES || !looksSafe(svg)) return { status: "not-found" };
  return { status: "ok", svg };
}

/** The symbol's SVG for a set code. Errors aren't kept, so a later call tries again. */
export function fetchSetSymbol(rawCode: string, fetchImpl: typeof fetch = fetch): Promise<SetSymbolResult> {
  const code = rawCode.trim().toLowerCase();
  if (!SET_CODE.test(code)) return Promise.resolve({ status: "not-found" });
  const cached = cache.get(code);
  if (cached) return cached;
  const promise = load(code, fetchImpl).catch((): SetSymbolResult => ({ status: "error" }));
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(code, promise);
  void promise.then((result) => {
    if (result.status === "error") cache.delete(code);
  });
  return promise;
}

/** For tests. */
export function clearSetSymbolCache(): void {
  cache.clear();
}
