/**
 * Runs the real OpenCV.js (it works in Node too) on synthetic frames, so the
 * OpenCV calls in the detector are exercised, not just the pure picker.
 */
import { beforeAll, describe, expect, it } from "@jest/globals";

import { join } from "path";

import { readPng } from "../__fixtures__/readPng";
import { applyHomography, homography, isPlausibleCardQuad, rectToQuad, type Quad } from "../geometry";
import { growToOuterBorder } from "../outerBorder";
import type { RgbaImage } from "../preprocess";
import { opencvDetect, outermost, type Detection } from "./detector";
import { loadOpenCv, type Cv } from "./opencv";

const W = 960;
const H = 720;

/** A card with a dark border on a mottled background, through a perspective quad. */
function scene(quad: Quad | null, background = 90): RgbaImage {
  const toCard = quad && homography(quad, rectToQuad({ x: 0, y: 0, width: 63, height: 88 }));
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = background + ((x * 7 + y * 3) % 11);
      if (toCard) {
        const p = applyHomography(toCard, { x: x + 0.5, y: y + 0.5 });
        if (p.x >= 0 && p.y >= 0 && p.x < 63 && p.y < 88) {
          v = p.x < 3 || p.x > 60 || p.y < 3 || p.y > 85 ? 20 : 200;
        }
      }
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

let cv: Cv;
beforeAll(async () => {
  cv = (await loadOpenCv()).cv;
}, 120_000);

describe("opencvDetect", () => {
  it("finds a tilted card's corners", () => {
    const quad: Quad = [
      { x: 350, y: 120 },
      { x: 640, y: 160 },
      { x: 600, y: 600 },
      { x: 300, y: 560 },
    ];
    const found = opencvDetect(cv, scene(quad));
    expect(found?.source).toBe("opencv");
    found!.quad.forEach((p, i) => {
      expect(Math.abs(p.x - quad[i]!.x)).toBeLessThan(8);
      expect(Math.abs(p.y - quad[i]!.y)).toBeLessThan(8);
    });
  });

  it("returns a portrait quad for a card lying sideways", () => {
    const quad: Quad = [
      { x: 200, y: 200 },
      { x: 720, y: 200 },
      { x: 720, y: 570 },
      { x: 200, y: 570 },
    ];
    const found = opencvDetect(cv, scene(quad));
    expect(found).not.toBeNull();
    const [tl, tr, , bl] = found!.quad;
    expect(Math.hypot(tl.x - bl.x, tl.y - bl.y)).toBeGreaterThan(Math.hypot(tl.x - tr.x, tl.y - tr.y));
  });

  it("returns null with no card in view", () => {
    expect(opencvDetect(cv, scene(null))).toBeNull();
  });
});

describe("opencvDetect on a real frame", () => {
  it("finds a black-bordered card on a dark mat, card-shaped and grown to its edge", () => {
    // Mat's frame (see ../outerBorder.test.ts): the corner model locked on a
    // skewed outline here. Edge search finds the inner frame; growing it
    // reaches the card's edge.
    const frame = readPng(join(__dirname, "../__fixtures__/black-border-on-dark-mat.png"));
    const found = opencvDetect(cv, frame);
    expect(found).not.toBeNull();
    expect(isPlausibleCardQuad(found!.quad, frame.width, frame.height)).toBe(true);
    const card: Quad = [
      { x: 303, y: 18 },
      { x: 622, y: 10 },
      { x: 655, y: 472 },
      { x: 309, y: 478 },
    ];
    growToOuterBorder(frame, found!.quad).forEach((p, i) => {
      expect(Math.abs(p.x - card[i]!.x)).toBeLessThanOrEqual(10);
      expect(Math.abs(p.y - card[i]!.y)).toBeLessThanOrEqual(10);
    });
  });
});

describe("outermost", () => {
  const det = (quad: Quad, source: Detection["source"]): Detection => ({ quad, score: 0.6, source });
  const inner = det(rectToQuad({ x: 300, y: 200, width: 200, height: 280 }), "pose");
  const outer = det(rectToQuad({ x: 280, y: 180, width: 240, height: 330 }), "opencv");
  const elsewhere = det(rectToQuad({ x: 600, y: 100, width: 300, height: 420 }), "opencv");

  it("takes the larger outline when it surrounds the smaller", () => {
    expect(outermost(inner, outer)).toBe(outer);
    expect(outermost(outer, inner)).toBe(outer);
  });

  it("keeps the first when the larger one is somewhere else", () => {
    expect(outermost(inner, elsewhere)).toBe(inner);
  });

  it("takes whichever there is", () => {
    expect(outermost(null, outer)).toBe(outer);
    expect(outermost(inner, null)).toBe(inner);
    expect(outermost(null, null)).toBeNull();
  });
});
