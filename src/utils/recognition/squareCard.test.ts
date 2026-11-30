import { join } from "path";

import { interiorAngles, type Quad } from "./geometry";
import type { RgbaImage } from "./preprocess";
import { readPng } from "./__fixtures__/readPng";
import { CARD_ASPECT, edgeSupport, minAreaRect, squareCard, toCardAspect } from "./squareCard";

const q = (...a: number[]): Quad => [
  { x: a[0]!, y: a[1]! },
  { x: a[2]!, y: a[3]! },
  { x: a[4]!, y: a[5]! },
  { x: a[6]!, y: a[7]! },
];

/** Mat's frame: Goblin Piledriver on his desk, with its corners measured by eye. */
const piledriver = readPng(join(__dirname, "../../../e2e/fixtures/goblin-piledriver-ons.png"));
const truth = q(238, 15, 560, 10, 562, 450, 258, 452);

function cornerError(a: Quad, b: Quad): number {
  return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));
}

describe("minAreaRect and toCardAspect", () => {
  it("boxes a skewed outline in a rectangle with square corners", () => {
    const rect = minAreaRect(q(120, 40, 300, 30, 310, 300, 100, 290));
    for (const angle of interiorAngles(rect)) expect(angle).toBeCloseTo(90, 5);
  });

  it("widens a near-card rectangle to a card's exact shape, and leaves other shapes alone", () => {
    const card = toCardAspect(q(0, 0, 100, 0, 100, 130, 0, 130))!;
    const width = card[1].x - card[0].x;
    const height = card[3].y - card[0].y;
    expect(height / width).toBeCloseTo(CARD_ASPECT, 5);
    expect(width).toBeCloseTo(100, 5); // only ever grows
    expect(toCardAspect(q(0, 0, 100, 0, 100, 100, 0, 100))).toBeNull();
  });
});

describe("squareCard on Mat's frame", () => {
  it("puts back a corner the detector pulled in, so the name and corner aren't cut", () => {
    // The corner model guessed the top-left corner 25 px inside the card, as on Mat's Wood Elves.
    const pulled = q(263, 40, 560, 10, 562, 450, 258, 452);
    const result = squareCard(piledriver, pulled);
    expect(result.squared).toBe(true);
    expect(cornerError(result.quad, truth)).toBeLessThan(8);
    for (const angle of interiorAngles(result.quad)) expect(Math.abs(angle - 90)).toBeLessThan(6);
  });

  it("keeps a good outline on the card's edges", () => {
    const result = squareCard(piledriver, truth);
    expect(cornerError(result.quad, truth)).toBeLessThan(8);
    expect(edgeSupport(piledriver, result.quad)).toBeGreaterThan(edgeSupport(piledriver, q(263, 40, 560, 10, 562, 450, 258, 452)));
  });
});

describe("squareCard on a card held at a real slant", () => {
  /** A bright, busy card shaped like a strong trapezoid on a flat dark table. */
  function slantedCard(quad: Quad): RgbaImage {
    const width = 400;
    const height = 400;
    const data = new Uint8ClampedArray(width * height * 4);
    const inside = (x: number, y: number) =>
      quad.every((a, i) => {
        const b = quad[(i + 1) % 4]!;
        return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
      });
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = inside(x + 0.5, y + 0.5) ? 200 + ((x * 7 + y * 13) % 40) : 30;
        data.set([v, v, v, 255], (y * width + x) * 4);
      }
    }
    return { width, height, data };
  }

  it("leaves a trapezoid alone when it fits the edges better than any rectangle", () => {
    const trapezoid = q(140, 60, 260, 60, 320, 340, 80, 340);
    const result = squareCard(slantedCard(trapezoid), trapezoid);
    expect(result.squared).toBe(false);
    expect(result.quad).toEqual(trapezoid);
  });
});
