/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";

import FocusTarget from "./page";
import { GRID_MODULES, targetGrid } from "~/utils/scan/focusTarget";

describe("Focus target page", () => {
  test("draws a card-sized target with its grid and print instructions", () => {
    render(<FocusTarget />);
    const target = screen.getByTestId("focus-target");
    expect(target.getAttribute("width")).toBe("63mm");
    expect(target.getAttribute("height")).toBe("88mm");
    const dark = targetGrid().flat().filter(Boolean).length;
    expect(screen.getByTestId("focus-target-grid").querySelectorAll("rect")).toHaveLength(dark);
    expect(screen.getByText(/Print this page at 100% scale/)).toBeTruthy();
  });
});

describe("targetGrid", () => {
  test("is the same every time, square, with three finder squares", () => {
    const grid = targetGrid();
    expect(grid).toEqual(targetGrid());
    expect(grid).toHaveLength(GRID_MODULES);
    for (const row of grid) expect(row).toHaveLength(GRID_MODULES);
    const n = GRID_MODULES;
    // Each finder's outer ring is dark and the module next to it is light.
    for (const [c, r] of [
      [0, 0],
      [n - 1, 0],
      [0, n - 1],
    ] as const) {
      expect(grid[r]![c]).toBe(true);
    }
    expect(grid[7]![0]).toBe(false);
    expect(grid[3]![3]).toBe(true);
    expect(grid[3]![1]).toBe(false);
  });

  test("the rest is a mix of dark and light", () => {
    const flat = targetGrid().flat();
    const share = flat.filter(Boolean).length / flat.length;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.7);
  });
});
