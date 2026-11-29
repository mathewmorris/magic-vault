import { describe, expect, it } from "@jest/globals";

import { cardSignature, signatureDistance, SWAP_SIGNATURE_DISTANCE, SwapWatch } from "./cardSignature";
import type { Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";

const W = 96;
const H = 128;
const whole: Quad = [
  { x: 0, y: 0 },
  { x: W, y: 0 },
  { x: W, y: H },
  { x: 0, y: H },
];

function frame(grey: (x: number, y: number) => number): RgbaImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = grey(x, y);
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

const topLight = (x: number, y: number) => (y < H / 2 ? 200 : 60) + (x % 16 < 8 ? 10 : 0);
const leftLight = (x: number, y: number) => (x < W / 2 ? 200 : 60) + (y % 16 < 8 ? 10 : 0);

describe("cardSignature", () => {
  it("the same card twice is the same", () => {
    const a = cardSignature(frame(topLight), whole);
    const b = cardSignature(frame(topLight), whole);
    expect(signatureDistance(a, b)).toBeCloseTo(0, 5);
  });

  it("a change of light alone barely moves it", () => {
    const a = cardSignature(frame(topLight), whole);
    const b = cardSignature(frame((x, y) => Math.min(255, topLight(x, y) * 0.7 + 20)), whole);
    expect(signatureDistance(a, b)).toBeLessThan(0.1);
  });

  it("a different card is past the swap line", () => {
    const a = cardSignature(frame(topLight), whole);
    const b = cardSignature(frame(leftLight), whole);
    expect(signatureDistance(a, b)).toBeGreaterThanOrEqual(SWAP_SIGNATURE_DISTANCE);
  });

  it("can't compare signatures of different sizes", () => {
    expect(signatureDistance(new Float32Array(4), new Float32Array(3))).toBe(Infinity);
    expect(signatureDistance(new Float32Array(0), new Float32Array(0))).toBe(Infinity);
  });
});

describe("SwapWatch", () => {
  const first = new Float32Array([1, -1, 1, -1]);
  const other = new Float32Array([-1, 1, -1, 1]);
  const close = new Float32Array([0.9, -1, 1, -0.9]);

  it("one or two odd looks are a wobble, not a new card", () => {
    const watch = new SwapWatch(3);
    watch.reset(first);
    expect(watch.check(other)).toBe(false);
    expect(watch.check(other)).toBe(false);
    expect(watch.check(first)).toBe(false);
    expect(watch.check(other)).toBe(false);
    expect(watch.check(other)).toBe(false);
  });

  it("three different looks in a row is a new card, once", () => {
    const watch = new SwapWatch(3);
    watch.reset(first);
    expect([watch.check(other), watch.check(other), watch.check(other)]).toEqual([false, false, true]);
    expect(watch.check(other)).toBe(false);
  });

  it("follows the card it's watching as it drifts", () => {
    const watch = new SwapWatch(1);
    watch.reset(first);
    expect(watch.check(close)).toBe(false);
    expect(watch.check(other)).toBe(true);
  });

  it("after the card was out of sight, a look-alike card (0.35 to 0.46 apart, like Mat's elves) counts in two looks", () => {
    // Distance 0.4: under the usual line, over the disturbed one.
    const alike = new Float32Array([1, -1, 1, 0.6]);
    const still = new SwapWatch();
    still.reset(first);
    expect([still.check(alike), still.check(alike), still.check(alike), still.check(alike)]).toEqual([false, false, false, false]);

    const swapped = new SwapWatch();
    swapped.reset(first);
    swapped.disturb();
    expect([swapped.check(alike), swapped.check(alike)]).toEqual([false, true]);
  });

  it("a disturbed card that comes back the same is still the same card", () => {
    const watch = new SwapWatch();
    watch.reset(first);
    watch.disturb();
    for (let i = 0; i < 5; i++) expect(watch.check(close)).toBe(false);
  });

  it("does nothing before a capture or without a look", () => {
    const watch = new SwapWatch(1);
    expect(watch.check(other)).toBe(false);
    watch.reset(first);
    expect(watch.check(null)).toBe(false);
  });
});

describe("cardSignature on a held card", () => {
  it("an outline wobbling by 1% of the frame stays well under the swap line", () => {
    // A card: dark border, a name bar, shaded art, a text box, in a bigger frame.
    const big = (x: number, y: number) => {
      if (x < 16 || x >= 80 || y < 16 || y >= 112) return 40;
      if (x < 19 || x >= 77 || y < 19 || y >= 109) return 20;
      if (y < 27) return 200;
      if (y < 66) return 120 + 70 * Math.sin(x / 7) * Math.cos(y / 9);
      return 225;
    };
    const image = frame(big);
    const card: Quad = [
      { x: 16, y: 16 },
      { x: 80, y: 16 },
      { x: 80, y: 112 },
      { x: 16, y: 112 },
    ];
    const reference = cardSignature(image, card);
    const wobble = Math.hypot(W, H) * 0.01;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, -1], [1, -1]] as const) {
      const moved = card.map((p, i) => ({ x: p.x + dx * wobble * (i % 2 ? 1 : -1), y: p.y + dy * wobble })) as Quad;
      expect(signatureDistance(reference, cardSignature(image, moved))).toBeLessThan(SWAP_SIGNATURE_DISTANCE);
    }
  });
});
