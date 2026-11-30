import { describe, expect, it } from "@jest/globals";
import { join } from "path";

import { readPng } from "./__fixtures__/readPng";
import { applyHomography, homography, rectToQuad, type Quad } from "./geometry";
import { growToOuterBorder } from "./outerBorder";
import type { RgbaImage } from "./preprocess";

/**
 * Mat's frame: a black-bordered Goblin Piledriver (2002) on a dark textured
 * playmat, under a desk lamp, 863 x 486. The scanner's overlay was painted
 * out of the screenshot.
 */
const frame = readPng(join(__dirname, "__fixtures__/black-border-on-dark-mat.png"));
/** The card's edge in that frame, read off the picture by eye. */
const CARD: Quad = [
  { x: 303, y: 18 },
  { x: 622, y: 10 },
  { x: 655, y: 472 },
  { x: 309, y: 478 },
];
/** Where the orange frame meets the black border: what edge search finds there. */
const INNER: Quad = [
  { x: 320, y: 40 },
  { x: 607, y: 24 },
  { x: 638, y: 454 },
  { x: 326, y: 457 },
];

function expectNear(actual: Quad, expected: Quad, pixels: number) {
  actual.forEach((p, i) => {
    expect(Math.abs(p.x - expected[i]!.x)).toBeLessThanOrEqual(pixels);
    expect(Math.abs(p.y - expected[i]!.y)).toBeLessThanOrEqual(pixels);
  });
}

/** A light card on a flat dark table: the band past its edge is as flat as a border. */
function flatTable(quad: Quad): RgbaImage {
  const W = 800;
  const H = 600;
  const toCard = homography(quad, rectToQuad({ x: 0, y: 0, width: 63, height: 88 }));
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = applyHomography(toCard, { x: x + 0.5, y: y + 0.5 });
      const onCard = p.x >= 0 && p.y >= 0 && p.x < 63 && p.y < 88;
      const v = onCard ? 190 + ((x * 13 + y * 7) % 23) : 30;
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

describe("growToOuterBorder", () => {
  it("grows an outline on the inner frame out to the card's edge", () => {
    expectNear(growToOuterBorder(frame, INNER), CARD, 8);
  });

  it("leaves an outline already on the card's edge alone", () => {
    expect(growToOuterBorder(frame, CARD)).toEqual(CARD);
  });

  it("leaves a card on a plain dark table alone", () => {
    const quad: Quad = [
      { x: 250, y: 100 },
      { x: 530, y: 100 },
      { x: 530, y: 490 },
      { x: 250, y: 490 },
    ];
    expect(growToOuterBorder(flatTable(quad), quad)).toEqual(quad);
  });
});
