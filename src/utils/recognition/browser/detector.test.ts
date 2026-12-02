/**
 * createCardDetector with a stand-in for OpenCV.js whose module object has
 * an Emscripten-style `then`, like the real one.
 */
import { describe, expect, it, jest } from "@jest/globals";

let thenCalls = 0;
const runtime = {
  Mat: function Mat() {
    return undefined;
  },
  // Emscripten's Module.then calls back right away once the runtime is up,
  // with the module itself, so a promise resolved with it never settles.
  then(callback: (module: unknown) => void) {
    thenCalls++;
    if (thenCalls > 50) throw new Error("re-resolved with the OpenCV module over and over");
    callback(runtime);
    return runtime;
  },
};

jest.mock("./opencv", () => ({
  loadOpenCv: () => Promise.resolve({ cv: runtime }),
}));

import { join } from "path";

import type { Quad } from "../geometry";
import { readPng } from "../__fixtures__/readPng";
import { sleeveUp, whiteBorder } from "../__fixtures__/sleeveUp";
import { createCardDetector, finishDetection } from "./detector";

describe("createCardDetector", () => {
  it("loads OpenCV without resolving a promise with the module (that freezes the tab)", async () => {
    thenCalls = 0;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);

    const detector = await createCardDetector({ pose: null, useOpenCv: true });

    expect(detector.kinds).toEqual(["opencv"]);
    expect(thenCalls).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("finishDetection", () => {
  const q = (...a: number[]) => [0, 2, 4, 6].map((i) => ({ x: a[i]!, y: a[i + 1]! })) as Quad;

  it("drops an outline around Mat's blank sheet of paper: no card, no snap", () => {
    const paper = readPng(join(__dirname, "../__fixtures__/blank-paper-no-card.png"));
    expect(finishDetection(paper, { quad: q(123, 0, 811, 0, 860, 446, 170, 480), score: 0.65, source: "opencv" })).toBeNull();
  });

  it("keeps a card, squared, with a shape fit of about 1", () => {
    const frame = readPng(join(__dirname, "../../../../e2e/fixtures/goblin-piledriver-ons.png"));
    const found = finishDetection(frame, { quad: q(263, 40, 560, 10, 562, 450, 258, 452), score: 0.83, source: "pose" });
    expect(found).not.toBeNull();
    expect(found!.quad[0].x).toBeLessThan(246);
    expect(found!.fit).toBeGreaterThan(0.95);
    expect(found!.score).toBe(0.83);
  });
});

describe("finishDetection on a sleeved card", () => {
  const q = (...a: number[]) => [0, 2, 4, 6].map((i) => ({ x: a[i]!, y: a[i + 1]! })) as Quad;
  const piledriver = q(238, 15, 560, 10, 562, 450, 258, 452);
  const corner = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));

  it("ends at a white-bordered card's edge in a black sleeve on a dark mat, and doesn't grow past it", () => {
    // Arrange: Mat's Piledriver frame, its border painted white, in a black sleeve on a dark mat.
    const card = whiteBorder(readPng(join(__dirname, "../../../../e2e/fixtures/goblin-piledriver-ons.png")), piledriver);
    const { frame, sleeve } = sleeveUp(card, piledriver, { mm: 1.5, kind: "black", glare: [0.5], table: [30, 30, 32] });

    // Act
    const found = finishDetection(frame, { quad: sleeve, score: 0.9, source: "pose" }, { plainSleeves: true });

    // Assert
    expect(found?.sleeve).toBe("black");
    expect(corner(found!.quad, piledriver)).toBeLessThan(5);
  });

  it("leaves clear and black sleeves alone with the plainSleeves flag off, as production does", () => {
    const { frame, sleeve } = sleeveUp(
      readPng(join(__dirname, "../../../../e2e/fixtures/goblin-piledriver-ons.png")),
      piledriver,
      { mm: 1.5, kind: "clear", glare: [0.3] },
    );
    const on = finishDetection(frame, { quad: sleeve, score: 0.9, source: "pose" }, { plainSleeves: true });
    const off = finishDetection(frame, { quad: sleeve, score: 0.9, source: "pose" }, { plainSleeves: false });
    expect(on?.sleeve).toBe("clear");
    expect(corner(on!.quad, piledriver)).toBeLessThan(5);
    expect(off?.sleeve).toBeUndefined();
    expect(corner(off!.quad, piledriver)).toBeGreaterThan(5);
  });

  it("ends at the card's edge, not the sleeve's", () => {
    const frame = readPng(join(__dirname, "../__fixtures__/blue-sleeve-imperious-perfect.png"));
    const q = (...a: number[]) => [0, 2, 4, 6].map((i) => ({ x: a[i]!, y: a[i + 1]! })) as Quad;
    const found = finishDetection(frame, { quad: q(216, 55, 511, 50, 530, 470, 204, 480), score: 0.97, source: "pose" });
    expect(found).not.toBeNull();
    // The card's top-left corner is at about (225, 67); the sleeve's at (216, 55).
    expect(Math.hypot(found!.quad[0].x - 225, found!.quad[0].y - 67)).toBeLessThan(6);
    expect(found!.fit).toBeGreaterThan(0.95);
  });
});
