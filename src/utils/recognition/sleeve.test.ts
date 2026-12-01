import { join } from "path";

import type { Quad } from "./geometry";
import { readPng } from "./__fixtures__/readPng";
import { findInSleeve, stripSleeve } from "./sleeve";
import { sleeveUp, whiteBorder } from "./__fixtures__/sleeveUp";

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

  // Mat's real frames, with a clear or black sleeve painted around the card:
  // the sleeve sticks out a millimetre or two, the plastic's edge shows as a
  // faint line, and glare crosses it in streaks.
  const piledriverFrame = () => readPng(join(__dirname, "../../../e2e/fixtures/goblin-piledriver-ons.png"));
  const piledriver = q(238, 15, 560, 10, 562, 450, 258, 452);
  const grenade = q(24, 20, 462, 20, 462, 620, 24, 620);

  it.each([1, 1.5, 2])("finds a black-bordered card in a clear sleeve %s mm wide, with glare", (mm) => {
    const { frame, sleeve } = sleeveUp(piledriverFrame(), piledriver, { mm, kind: "clear", glare: [0.15, 0.55] });
    const found = findInSleeve(frame, sleeve);
    expect(found.kind).toBe("clear");
    expect(cornerError(found.quad, piledriver)).toBeLessThan(5);
  });

  it("finds Goblin Grenade in a clear sleeve on the table", () => {
    const { frame, sleeve } = sleeveUp(fixture("goblin-grenade-frame.png"), grenade, { mm: 1.5, kind: "clear", glare: [0.4] });
    const found = findInSleeve(frame, sleeve);
    expect(found.kind).toBe("clear");
    expect(cornerError(found.quad, grenade)).toBeLessThan(5);
  });

  it.each([1, 2])("finds a white-bordered card in a black sleeve %s mm wide, with glare", (mm) => {
    const card = whiteBorder(piledriverFrame(), piledriver);
    const { frame, sleeve } = sleeveUp(card, piledriver, { mm, kind: "black", glare: [0.3, 0.7] });
    const found = findInSleeve(frame, sleeve);
    expect(found.kind).toBe("black");
    expect(cornerError(found.quad, piledriver)).toBeLessThan(5);
  });

  it("leaves a black-bordered card in a black sleeve alone, since its edge doesn't show", () => {
    const { frame, sleeve } = sleeveUp(piledriverFrame(), piledriver, { mm: 1.5, kind: "black" });
    expect(stripSleeve(frame, sleeve)).toEqual(sleeve);
  });

  it("leaves an unsleeved white-bordered card alone", () => {
    const frame = whiteBorder(piledriverFrame(), piledriver);
    expect(stripSleeve(frame, piledriver)).toEqual(piledriver);
  });

  it("still finds the card in Mat's blue sleeve with glare across it", () => {
    const frame = fixture("blue-sleeve-imperious-perfect.png");
    const sleeve = q(216, 55, 511, 50, 530, 470, 204, 480);
    const card = q(225, 67, 503, 63, 520, 462, 215, 471);
    // Streaks laid over the frame as it is: no sleeve painted, just the glare.
    const { frame: glared } = sleeveUp(frame, card, { mm: 0, kind: "clear", glare: [0.2, 0.6] });
    const found = findInSleeve(glared, sleeve);
    expect(found.kind).toBe("coloured");
    expect(cornerError(found.quad, card)).toBeLessThan(5);
  });

  it("lands on the card's own edge to the pixel in a clear sleeve, so the set and number line reads", () => {
    // The CI clear-sleeve video, drawn by hand: a 430 x 600 black-bordered card
    // at (424, 60), 8 px of plastic, a 2 px bright edge, a pale desk, and the
    // sleeve's outer edge as the starting outline, a little skewed.
    const width = 1280;
    const height = 720;
    const data = new Uint8ClampedArray(width * height * 4);
    const card = q(424, 60, 854, 60, 854, 660, 424, 660);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const within = (grow: number) => x >= 424 - grow && x < 854 + grow && y >= 60 - grow && y < 660 + grow;
        let c = [0xb4, 0xad, 0xa2];
        if (within(10)) c = [0xd4, 0xcf, 0xc6];
        if (within(8)) c = [0xa9, 0xa2, 0x97];
        if (within(0)) {
          const u = (x - 424) / 430;
          const v = (y - 60) / 600;
          const border = u < 0.05 || u > 0.95 || v < 0.04 || v > 0.96;
          c = border ? [12, 12, 14] : v < 0.55 ? [120 + ((x * 7 + y * 3) % 60), 70, 50] : [225, 220, 210];
        }
        data.set([c[0]!, c[1]!, c[2]!, 255], (y * width + x) * 4);
      }
    }
    const found = findInSleeve({ width, height, data }, q(418, 54, 860, 52, 861, 667, 416, 668));
    expect(found.kind).toBe("clear");
    // Corners sit half a pixel out from the pixel grid (refineQuad's convention).
    expect(cornerError(found.quad, card)).toBeLessThan(1);
  });
});
