import { describe, expect, it } from "@jest/globals";

import { cardTextSharpness, FocusSampler, lumaSpread, quadBounds, regionSharpness, textSharpness } from "./focus";
import type { RgbaImage } from "./preprocess";

/** w x h grey image; `sharp` draws a 1px checkerboard (lots of edges), else flat. */
function image(width: number, height: number, sharp: (x: number, y: number) => boolean): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sharp(x, y) ? ((x + y) % 2 ? 255 : 0) : 128;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe("quadBounds", () => {
  it("boxes the quad and clamps it to the frame", () => {
    const quad = [
      { x: -5, y: 10 },
      { x: 50, y: 5 },
      { x: 60, y: 80 },
      { x: 2, y: 120 },
    ] as const;
    expect(quadBounds([...quad] as never, 55, 100)).toEqual({ x: 0, y: 5, width: 55, height: 95 });
  });
});

describe("regionSharpness", () => {
  it("scores an edgy region above a flat one", () => {
    const img = image(40, 40, (x) => x < 20);
    expect(regionSharpness(img, { x: 0, y: 0, width: 20, height: 40 }, 1)).toBeGreaterThan(1000);
    expect(regionSharpness(img, { x: 22, y: 0, width: 18, height: 40 }, 1)).toBe(0);
  });
});

describe("FocusSampler", () => {
  it("waits out a refocus and keeps the sharp frames after it", () => {
    // Sharp, then blurred while the camera hunts, then sharper than before.
    const scores = [50, 10, 8, 12, 60, 90, 95, 94, 93, 92];
    const sampler = new FocusSampler<number>({ keep: 3, minSamples: 4, patience: 3, tolerance: 0.1 });
    let taken = 0;
    for (const score of scores) {
      if (sampler.done()) break;
      sampler.add(taken++, score);
    }
    expect(sampler.done()).toBe(true);
    // Not fooled by the blurred run; stopped once 90, 95, 94 sat within 10% of the best.
    expect(sampler.count).toBe(8);
    expect(sampler.frames()).toEqual([5, 6, 7]);
  });

  it("stops after minSamples when nothing changes (a steady, focused camera)", () => {
    const sampler = new FocusSampler<number>({ minSamples: 4, patience: 3 });
    let i = 0;
    while (!sampler.done()) sampler.add(i++, 40);
    expect(sampler.count).toBe(4);
    expect(sampler.frames()).toEqual([0, 1, 2]);
  });

  it("gives up at maxSamples while sharpness keeps climbing", () => {
    const sampler = new FocusSampler<number>({ maxSamples: 6 });
    let i = 0;
    while (!sampler.done()) sampler.add(i, 10 * 2 ** i++);
    expect(sampler.count).toBe(6);
    expect(sampler.frames()).toEqual([3, 4, 5]);
  });
});

describe("textSharpness", () => {
  const W = 120;
  const H = 168;
  const inTop = (y: number) => y >= H * 0.03 && y < H * 0.11;
  const inBottom = (y: number) => y >= H * 0.89 && y < H * 0.97;

  it("is high when both text lines are crisp", () => {
    const card = image(W, H, (_x, y) => inTop(y) || inBottom(y));
    expect(textSharpness(card)).toBeGreaterThan(1000);
  });

  it("is the softer of the two lines, so a blurry bottom line counts", () => {
    const card = image(W, H, (_x, y) => inTop(y));
    expect(textSharpness(card)).toBeLessThan(1);
  });

  it("ignores sharp art in the middle of the card", () => {
    const card = image(W, H, (_x, y) => !inTop(y) && !inBottom(y) && y > H * 0.15 && y < H * 0.85);
    expect(textSharpness(card)).toBeLessThan(1);
  });
});

/** Like `image`, but the checkerboard only swings `contrast` either side of mid grey. */
function dimImage(width: number, height: number, contrast: number, sharp: (x: number, y: number) => boolean): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sharp(x, y) ? 128 + ((x + y) % 2 ? contrast : -contrast) : 128;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe("textSharpness in dim light", () => {
  const W = 120;
  const H = 168;
  const inText = (y: number) => (y >= H * 0.03 && y < H * 0.11) || (y >= H * 0.89 && y < H * 0.97);

  it("measures the spread of brightness in a band", () => {
    const card = dimImage(W, H, 40, (_x, y) => inText(y));
    expect(lumaSpread(card, { x: 0, y: 6, width: W, height: 12 })).toBe(80);
  });

  it("scores crisp but low-contrast letters as if they had full contrast", () => {
    const dim = dimImage(W, H, 40, (_x, y) => inText(y));
    const raw = Math.min(
      regionSharpness(dim, { x: 6, y: 5, width: 108, height: 13 }, 1),
      regionSharpness(dim, { x: 6, y: 150, width: 108, height: 13 }, 1),
    );
    // 200 / 80 = 2.5x the contrast, so 6.25x the score.
    expect(textSharpness(dim)).toBeCloseTo(raw * 6.25, 0);
  });

  it("caps the boost, so faint noise doesn't pass for letters", () => {
    const faint = dimImage(W, H, 2, (_x, y) => inText(y));
    const raw = regionSharpness(faint, { x: 6, y: 5, width: 108, height: 13 }, 1);
    expect(textSharpness(faint)).toBeLessThanOrEqual(raw * 2.5 * 2.5 + 1e-6);
  });
});

describe("cardTextSharpness", () => {
  it("doesn't blow a small card up before scoring it, so crisp letters stay crisp", () => {
    // A 1px checkerboard card 120x168 in a 300x300 frame.
    const frame = image(300, 300, (x, y) => x >= 50 && x < 170 && y >= 50 && y < 218);
    const quad = [
      { x: 50, y: 50 },
      { x: 170, y: 50 },
      { x: 170, y: 218 },
      { x: 50, y: 218 },
    ] as const;
    const native = cardTextSharpness(frame, [...quad] as never, 488, 680);
    // Scored at its own size, the checkerboard is as sharp as it gets.
    expect(native).toBeGreaterThan(1000);
  });
});
