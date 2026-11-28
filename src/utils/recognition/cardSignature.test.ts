import { describe, expect, it } from "@jest/globals";

import { cardSignature, signatureDistance, SWAP_SIGNATURE_DISTANCE } from "./cardSignature";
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
