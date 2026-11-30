import { join } from "path";

import type { Quad } from "./geometry";
import { readPng } from "./__fixtures__/readPng";
import { cardDetail, cardShapeFit } from "./cardContent";
import { CARD_MIN_DETAIL } from "./scoringConfig";

const q = (...a: number[]): Quad => [
  { x: a[0]!, y: a[1]! },
  { x: a[2]!, y: a[3]! },
  { x: a[4]!, y: a[5]! },
  { x: a[6]!, y: a[7]! },
];

describe("cardDetail", () => {
  it("finds no card in Mat's blank sheet of paper, which the edge search outlined and snapped", () => {
    const paper = readPng(join(__dirname, "__fixtures__/blank-paper-no-card.png"));
    expect(cardDetail(paper, q(123, 0, 811, 0, 860, 446, 170, 480))).toBeLessThan(CARD_MIN_DETAIL / 2);
  });

  it("finds a card in Mat's frames", () => {
    const piledriver = readPng(join(__dirname, "../../../e2e/fixtures/goblin-piledriver-ons.png"));
    expect(cardDetail(piledriver, q(238, 15, 560, 10, 562, 450, 258, 452))).toBeGreaterThan(CARD_MIN_DETAIL * 2);
    const blackBorder = readPng(join(__dirname, "__fixtures__/black-border-on-dark-mat.png"));
    expect(cardDetail(blackBorder, q(303, 18, 622, 10, 655, 472, 309, 478))).toBeGreaterThan(CARD_MIN_DETAIL * 2);
  });
});

describe("cardShapeFit", () => {
  it("reads 1 for a card-shaped rectangle, upright or sideways, and with a webcam's slight slant", () => {
    expect(cardShapeFit(q(0, 0, 63, 0, 63, 88, 0, 88))).toBe(1);
    expect(cardShapeFit(q(0, 0, 88, 0, 88, 63, 0, 63))).toBe(1);
    expect(cardShapeFit(q(238, 15, 560, 10, 562, 450, 258, 452))).toBe(1);
  });

  it("drops for skewed corners or the wrong shape", () => {
    expect(cardShapeFit(q(40, 0, 103, 0, 63, 88, 0, 88))).toBeLessThan(0.3);
    expect(cardShapeFit(q(0, 0, 100, 0, 100, 100, 0, 100))).toBeLessThan(0.4);
  });
});
