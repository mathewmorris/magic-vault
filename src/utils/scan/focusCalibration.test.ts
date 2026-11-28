/**
 * @jest-environment jsdom
 */
import {
  bestDistance,
  coarsePlan,
  FOCUS_KEY_PREFIX,
  finePlan,
  forgetFocus,
  loadFocus,
  saveFocus,
  SharpnessMeter,
  snapToRange,
} from "./focusCalibration";

const webcam = { min: 0, max: 250, step: 5 };

describe("sweep plans", () => {
  test("the first pass covers the whole range on the camera's steps", () => {
    expect(coarsePlan(webcam)).toEqual([0, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250]);
  });

  test("steps that don't divide evenly still land on the camera's steps", () => {
    const plan = coarsePlan({ min: 0, max: 1, step: 0.03 }, 4);
    expect(plan[0]).toBe(0);
    for (const value of plan) expect(Math.round(value / 0.03) * 0.03).toBeCloseTo(value, 6);
  });

  test("the second pass looks between the best stop's neighbours", () => {
    expect(finePlan(webcam, 100, 25)).toEqual([75, 85, 90, 100, 110, 115, 125]);
  });

  test("the second pass stays inside the range at its ends", () => {
    const plan = finePlan(webcam, 0, 25);
    expect(plan[0]).toBe(0);
    expect(plan[plan.length - 1]).toBe(25);
  });

  test("snaps a value to the camera's steps", () => {
    expect(snapToRange(103, webcam)).toBe(105);
    expect(snapToRange(-4, webcam)).toBe(0);
    expect(snapToRange(999, webcam)).toBe(250);
  });
});

describe("bestDistance", () => {
  test("finds a peak between stops", () => {
    // Sharpness peaks at 110: a parabola sampled every 25.
    const samples = [50, 75, 100, 125, 150].map((d) => ({ distance: d, sharpness: 1000 - (d - 110) ** 2 / 10 }));
    expect(bestDistance(samples)).toBeCloseTo(110, 5);
  });

  test("a peak at the end of the range is the end", () => {
    const samples = [0, 25, 50].map((d) => ({ distance: d, sharpness: 100 - d }));
    expect(bestDistance(samples)).toBe(0);
  });

  test("keeps the sharpest of several looks at one stop and ignores junk", () => {
    const samples = [
      { distance: 50, sharpness: 10 },
      { distance: 50, sharpness: 300 },
      { distance: 100, sharpness: 200 },
      { distance: 150, sharpness: Number.NaN },
    ];
    expect(bestDistance(samples)).toBe(50);
  });

  test("nothing to go on", () => {
    expect(bestDistance([])).toBeNull();
  });

  test("a flat top takes the best stop", () => {
    expect(
      bestDistance([
        { distance: 0, sharpness: 5 },
        { distance: 10, sharpness: 5 },
        { distance: 20, sharpness: 5 },
      ]),
    ).toBe(0);
  });
});

describe("SharpnessMeter", () => {
  test("smooths readings and remembers the best", () => {
    const meter = new SharpnessMeter(0.5);
    expect(meter.push(100)).toBe(100);
    expect(meter.push(200)).toBe(150);
    expect(meter.peak).toBe(150);
    meter.push(50);
    expect(meter.value).toBe(100);
    expect(meter.fraction).toBeCloseTo(100 / 150);
  });

  test("ignores readings that aren't numbers and resets", () => {
    const meter = new SharpnessMeter();
    meter.push(Number.NaN);
    expect(meter.value).toBeNull();
    expect(meter.fraction).toBe(0);
    meter.push(10);
    meter.reset();
    expect(meter.value).toBeNull();
    expect(meter.peak).toBe(0);
  });
});

describe("saved focus", () => {
  beforeEach(() => window.localStorage.clear());

  test("saves, loads and forgets per camera", () => {
    saveFocus("cam-a", 105, 1800, new Date("2026-11-28T12:00:00Z"));
    expect(loadFocus("cam-a")).toEqual({ distance: 105, sharpness: 1800, savedAt: "2026-11-28T12:00:00.000Z" });
    expect(loadFocus("cam-b")).toBeNull();
    forgetFocus("cam-a");
    expect(loadFocus("cam-a")).toBeNull();
  });

  test("ignores anything that isn't a saved focus", () => {
    window.localStorage.setItem(FOCUS_KEY_PREFIX + "x", "not json");
    window.localStorage.setItem(FOCUS_KEY_PREFIX + "y", JSON.stringify({ distance: "near" }));
    expect(loadFocus("x")).toBeNull();
    expect(loadFocus("y")).toBeNull();
  });
});
