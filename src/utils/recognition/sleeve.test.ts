import { join } from "path";

import type { Quad } from "./geometry";
import { readPng } from "./__fixtures__/readPng";
import { stripSleeve } from "./sleeve";

const q = (...a: number[]): Quad => [
  { x: a[0]!, y: a[1]! },
  { x: a[2]!, y: a[3]! },
  { x: a[4]!, y: a[5]! },
  { x: a[6]!, y: a[7]! },
];
const fixture = (name: string) => readPng(join(__dirname, "__fixtures__", name));

function cornerError(a: Quad, b: Quad): number {
  return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));
}

describe("stripSleeve", () => {
  it("finds Imperious Perfect inside Mat's blue sleeve", () => {
    // Mat's frame (the scanner's green outline is drawn on it, on the sleeve's edge).
    const frame = fixture("blue-sleeve-imperious-perfect.png");
    const sleeve = q(216, 55, 511, 50, 530, 470, 204, 480);
    // The card's own corners, measured by eye on the zoomed frame.
    const card = q(225, 67, 503, 63, 520, 462, 215, 471);
    expect(cornerError(stripSleeve(frame, sleeve), card)).toBeLessThan(5);
  });

  it("leaves unsleeved cards alone: a card's own black border isn't a sleeve", () => {
    const piledriver = readPng(join(__dirname, "../../../e2e/fixtures/goblin-piledriver-ons.png"));
    const outline = q(238, 15, 560, 10, 562, 450, 258, 452);
    expect(stripSleeve(piledriver, outline)).toEqual(outline);
    const blackBorder = fixture("black-border-on-dark-mat.png");
    const card = q(303, 18, 622, 10, 655, 472, 309, 478);
    expect(stripSleeve(blackBorder, card)).toEqual(card);
  });
});
