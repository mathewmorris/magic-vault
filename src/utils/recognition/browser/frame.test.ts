/** @jest-environment node */
import { describe, expect, it } from "@jest/globals";

import { releaseCanvas } from "./frame";

describe("releaseCanvas", () => {
  it("shrinks the canvas to nothing so its pixels are freed right away", () => {
    const canvas = { width: 1920, height: 1080 };
    releaseCanvas(canvas);
    expect(canvas).toEqual({ width: 0, height: 0 });
  });

  it("ignores a missing canvas", () => {
    expect(() => releaseCanvas(null)).not.toThrow();
  });
});
