import { describe, expect, test } from "@jest/globals";

import { SHEET_DRAG_STEP, settleSheet } from "./bottomSheet";

describe("settleSheet", () => {
  test("a small drag snaps back", () => {
    expect(settleSheet("half", 20)).toBe("half");
    expect(settleSheet("full", -20)).toBe("full");
  });

  test("dragging up opens it all the way", () => {
    expect(settleSheet("half", SHEET_DRAG_STEP + 1)).toBe("full");
  });

  test("dragging down from full shrinks it to half, and a long drag closes it", () => {
    expect(settleSheet("full", -(SHEET_DRAG_STEP + 1))).toBe("half");
    expect(settleSheet("full", -(SHEET_DRAG_STEP * 3 + 1))).toBe("closed");
  });

  test("dragging down from half closes it", () => {
    expect(settleSheet("half", -(SHEET_DRAG_STEP + 1))).toBe("closed");
  });

  test("a quick flick counts even when it's short", () => {
    expect(settleSheet("half", 30, -1)).toBe("full");
    expect(settleSheet("half", -30, 1)).toBe("closed");
  });
});
