import {
  candidateSets,
  decodeSymbol,
  encodeSymbol,
  fillHoles,
  maskFill,
  normalizeSymbol,
  scoreSetSymbol,
  shapeTrust,
  shapeToMask,
  symbolSimilarity,
  SYMBOL_SIZE,
} from "./setSymbol";

/** A w x h mask with `inside(x, y)` set. */
function draw(w: number, h: number, inside: (x: number, y: number) => boolean): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = inside(x, y) ? 1 : 0;
  return mask;
}

const ellipse = (w: number, h: number) =>
  draw(w, h, (x, y) => ((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2 <= 1);
const triangle = (w: number, h: number) => draw(w, h, (x, y) => Math.abs(x + 0.5 - w / 2) <= ((y + 0.5) / h) * (w / 2));
const crown = (w: number, h: number) =>
  draw(w, h, (x, y) => y >= h * 0.4 || (y >= h * 0.05 && (x < w * 0.2 || Math.abs(x - w / 2) < w * 0.1 || x >= w * 0.8)));

describe("fillHoles", () => {
  test("a ring becomes a disc", () => {
    const ring = draw(20, 20, (x, y) => {
      const d = Math.hypot(x - 9.5, y - 9.5);
      return d <= 9 && d >= 6;
    });
    const disc = draw(20, 20, (x, y) => Math.hypot(x - 9.5, y - 9.5) <= 9);
    expect(Array.from(fillHoles(ring, 20, 20))).toEqual(Array.from(disc));
  });
});

describe("normalizeSymbol", () => {
  test("fits the long side to the square and centres the short one", () => {
    const mask = normalizeSymbol(draw(40, 20, () => true), 40, 20)!;
    let rows = 0;
    for (let y = 0; y < SYMBOL_SIZE; y++) if (mask[y * SYMBOL_SIZE + 16]) rows++;
    expect(rows).toBe(SYMBOL_SIZE / 2);
    expect(mask[0]).toBe(0);
    expect(mask[(SYMBOL_SIZE / 2) * SYMBOL_SIZE]).toBe(1);
  });

  test("crops away empty margins", () => {
    const padded = draw(60, 60, (x, y) => x >= 20 && x < 40 && y >= 10 && y < 50);
    const tight = draw(20, 40, () => true);
    expect(Array.from(normalizeSymbol(padded, 60, 60)!)).toEqual(Array.from(normalizeSymbol(tight, 20, 40)!));
  });

  test("an empty mask is null", () => {
    expect(normalizeSymbol(new Uint8Array(100), 10, 10)).toBeNull();
  });
});

describe("symbolSimilarity", () => {
  const big = normalizeSymbol(ellipse(120, 100), 120, 100)!;

  test("the same shape at another size matches closely", () => {
    expect(symbolSimilarity(big, normalizeSymbol(ellipse(27, 23), 27, 23)!)).toBeGreaterThan(0.9);
  });

  test("a different shape matches less", () => {
    const other = normalizeSymbol(triangle(120, 100), 120, 100)!;
    expect(symbolSimilarity(big, other)).toBeLessThan(0.75);
  });

  test("a one-pixel offset costs nothing", () => {
    const shifted = new Uint8Array(SYMBOL_SIZE * SYMBOL_SIZE);
    for (let y = 0; y < SYMBOL_SIZE; y++) for (let x = 1; x < SYMBOL_SIZE; x++) shifted[y * SYMBOL_SIZE + x] = big[y * SYMBOL_SIZE + x - 1]!;
    expect(symbolSimilarity(big, shifted)).toBeCloseTo(1, 1);
  });

  test("a wide shape never matches a tall one well", () => {
    const tall = normalizeSymbol(ellipse(50, 120), 50, 120)!;
    expect(symbolSimilarity(big, tall)).toBeLessThan(0.6);
  });
});

describe("scoreSetSymbol", () => {
  test("the right set scores highest, with a clear lead", () => {
    // Read off a card: small, a bit ragged.
    const read = ellipse(27, 23);
    read[0 * 27 + 13] = 0;
    const references = {
      ELL: normalizeSymbol(ellipse(200, 170), 200, 170),
      TRI: normalizeSymbol(triangle(200, 170), 200, 170),
      CRN: normalizeSymbol(crown(200, 170), 200, 170),
      MISSING: null,
    };
    const scored = scoreSetSymbol({ mask: read, width: 27, height: 23, quality: 0.8 }, references)!;
    expect(Object.keys(scored.scores).sort()).toEqual(["crn", "ell", "tri"]);
    expect(scored.scores.ell!).toBeGreaterThan(0.85);
    expect(scored.scores.ell! - Math.max(scored.scores.tri!, scored.scores.crn!)).toBeGreaterThan(0.1);
    expect(scored.quality).toBe(0.8);
  });

  test("null with nothing to compare against", () => {
    expect(scoreSetSymbol({ mask: ellipse(10, 10), width: 10, height: 10, quality: 1 }, { a: null })).toBeNull();
  });

  test("holes in the read don't matter", () => {
    const ring = draw(30, 30, (x, y) => {
      const d = Math.hypot(x - 14.5, y - 14.5);
      return d <= 14 && d >= 9;
    });
    const disc = normalizeSymbol(draw(30, 30, (x, y) => Math.hypot(x - 14.5, y - 14.5) <= 14), 30, 30)!;
    expect(symbolSimilarity(shapeToMask({ mask: ring, width: 30, height: 30, quality: 1 })!, disc)).toBeGreaterThan(0.95);
  });
});

describe("encodeSymbol", () => {
  test("round-trips", () => {
    const mask = normalizeSymbol(crown(64, 50), 64, 50)!;
    const hex = encodeSymbol(mask);
    expect(hex).toHaveLength(256);
    expect(Array.from(decodeSymbol(hex)!)).toEqual(Array.from(mask));
  });

  test("anything else decodes to null", () => {
    expect(decodeSymbol("zz")).toBeNull();
  });
});

describe("candidateSets", () => {
  test("lower case, each once, in order, valid codes only, capped", () => {
    expect(candidateSets([{ set: "M11" }, { set: "2xm" }, { set: "m11" }, { set: null }, { set: "bad code" }])).toEqual([
      "m11",
      "2xm",
    ]);
    expect(candidateSets(Array.from({ length: 20 }, (_, i) => ({ set: `s${i}` })), 3)).toEqual(["s0", "s1", "s2"]);
  });
});

describe("how far a symbol's shape can be trusted", () => {
  test("a blob that fills its box is a blurred read and isn't trusted", () => {
    const solid = new Uint8Array(SYMBOL_SIZE * SYMBOL_SIZE).fill(1);
    expect(maskFill(solid)).toBeCloseTo(1);
    expect(shapeTrust(maskFill(solid))).toBe(0);
    // A ring: half its box or so.
    const ring = new Uint8Array(SYMBOL_SIZE * SYMBOL_SIZE);
    const c = (SYMBOL_SIZE - 1) / 2;
    for (let y = 0; y < SYMBOL_SIZE; y++)
      for (let x = 0; x < SYMBOL_SIZE; x++) {
        const r = Math.hypot(x - c, y - c);
        if (r < c && r > c * 0.6) ring[y * SYMBOL_SIZE + x] = 1;
      }
    expect(maskFill(ring)).toBeLessThan(0.7);
    expect(shapeTrust(maskFill(ring))).toBe(1);
    expect(shapeTrust(0.9)).toBeGreaterThan(0);
    expect(shapeTrust(0.9)).toBeLessThan(1);
  });
});
