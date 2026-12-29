import { describe, expect, test } from "@jest/globals";

import { SHEET_DRAG_STEP, settleSheet, tapSheet } from "./bottomSheet";

describe("settleSheet", () => {
  test("a small drag snaps back", () => {
    expect(settleSheet("half", 20)).toBe("half");
    expect(settleSheet("full", -20)).toBe("full");
  });

  test("dragging up grows it a stop", () => {
    expect(settleSheet("min", SHEET_DRAG_STEP + 1)).toBe("half");
    expect(settleSheet("half", SHEET_DRAG_STEP + 1)).toBe("full");
  });

  test("dragging down shrinks it a stop, a long drag two", () => {
    expect(settleSheet("full", -(SHEET_DRAG_STEP + 1))).toBe("half");
    expect(settleSheet("full", -(SHEET_DRAG_STEP * 3 + 1))).toBe("min");
    expect(settleSheet("half", -(SHEET_DRAG_STEP + 1))).toBe("min");
  });

  test("dragging down never closes it", () => {
    expect(settleSheet("min", -1000)).toBe("min");
    expect(settleSheet("half", -1000, 5)).toBe("min");
  });

  test("a quick flick counts even when it's short", () => {
    expect(settleSheet("half", 30, -1)).toBe("full");
    expect(settleSheet("half", -30, 1)).toBe("min");
  });
});

describe("tapSheet", () => {
  test("a tap on the handle grows it, and from full goes back to half", () => {
    expect(tapSheet("min")).toBe("half");
    expect(tapSheet("half")).toBe("full");
    expect(tapSheet("full")).toBe("half");
  });
});
