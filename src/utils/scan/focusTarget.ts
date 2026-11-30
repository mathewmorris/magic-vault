/**
 * The printable focus target: a card-sized (63 x 88 mm) pattern with a black
 * border, so the scanner finds its outline like a card's, fine text where a
 * card's name and collector line are (the two bands the text sharpness meter
 * reads), and a QR-like grid of small squares in the middle, all hard edges.
 *
 * Pure, so the page and its test share it.
 */

export const TARGET_WIDTH_MM = 63;
export const TARGET_HEIGHT_MM = 88;
export const TARGET_BORDER_MM = 3;
/** The grid: modules on a side and the size of each. */
export const GRID_MODULES = 25;
export const GRID_MODULE_MM = 2;

/** Same pattern every time (xorshift32), so every printout matches. */
function random(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x1_0000_0000;
  };
}

function inFinder(col: number, row: number, n: number): boolean {
  const corner = (c: number, r: number) => c < 8 && r < 8;
  return corner(col, row) || corner(n - 1 - col, row) || corner(col, n - 1 - row);
}

function finderDark(col: number, row: number, n: number): boolean {
  // Map into the top-left corner's frame; 7x7 rings with a 3x3 centre, 1 module of white around.
  const c = col < 8 ? col : n - 1 - col;
  const r = row < 8 ? row : n - 1 - row;
  if (c === 7 || r === 7) return false;
  const ring = Math.max(Math.abs(c - 3), Math.abs(r - 3));
  return ring === 3 || ring <= 1;
}

/** Which modules of the grid are black, row by row. */
export function targetGrid(n = GRID_MODULES, seed = 0x5eed): boolean[][] {
  const next = random(seed);
  return Array.from({ length: n }, (_, row) =>
    Array.from({ length: n }, (_, col) => (inFinder(col, row, n) ? finderDark(col, row, n) : next() < 0.5)),
  );
}
