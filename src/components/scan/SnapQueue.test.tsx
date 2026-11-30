/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import type { SnapItem } from "~/utils/scan/snapQueue";
import SnapQueue from "./SnapQueue";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const bolt = { id: "bolt", name: "Lightning Bolt", score: 0.9, imageUrl: null };

function item(id: number, overrides: Partial<SnapItem> = {}): SnapItem {
  return { id, at: id, frames: null, thumb: null, status: "queued", attempts: 0, reason: "left", ...overrides };
}

function show(items: SnapItem[], handlers: Partial<React.ComponentProps<typeof SnapQueue>> = {}) {
  render(
    <SnapQueue
      items={items}
      collectionName={null}
      canAdd
      undoId={null}
      busy={false}
      onPick={jest.fn()}
      onUndo={jest.fn()}
      onClear={jest.fn()}
      {...handlers}
    />,
  );
}

describe("SnapQueue pace", () => {
  test("says it's working one at a time, how long a card takes and when the queue will be done", () => {
    // Arrange
    const items = [
      item(1, { status: "added", option: bolt, ms: 6000 }),
      item(2, { status: "identifying", startedAt: Date.now() - 2000 }),
      item(3),
    ];

    // Act
    show(items);

    // Assert
    expect(screen.getByTestId("snap-pace").textContent).toBe(
      "Working through 2, one at a time, about 6.0 s a card, done in about 12 s",
    );
    const statuses = screen.getAllByTestId("snap-status").map((node) => node.textContent);
    expect(statuses).toContain("Added in 6.0 s");
    expect(statuses.some((text) => /^Working out which card\.\.\. \(\d+\.\d s\)$/.test(text ?? ""))).toBe(true);
  });

  test("shows no pace line before anything is snapped", () => {
    // Arrange, Act
    show([]);

    // Assert
    expect(screen.queryByTestId("snap-pace")).toBeNull();
  });
});

describe("SnapQueue buttons, trace and metrics", () => {
  const frame = { data: new Uint8ClampedArray(4), width: 1, height: 1 };

  test("offers Try again, Rescan later and Dismiss on a miss, and calls back with its id", () => {
    // Arrange
    const onRetry = jest.fn();
    const onLater = jest.fn();
    const onDismiss = jest.fn();
    show([item(7, { status: "missed", retryFrame: frame })], { onRetry, onLater, onDismiss });

    // Act
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(screen.getByRole("button", { name: "Rescan later" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    // Assert
    expect(onRetry).toHaveBeenCalledWith(7);
    expect(onLater).toHaveBeenCalledWith(7, true);
    expect(onDismiss).toHaveBeenCalledWith(7);
  });

  test("shows no buttons on an added card, and no Try again without a kept frame", () => {
    // Arrange
    show(
      [item(1, { status: "added", option: bolt }), item(2, { status: "unsure", later: true })],
      { onRetry: jest.fn(), onLater: jest.fn(), onDismiss: jest.fn() },
    );

    // Act
    const tryAgain = screen.queryByRole("button", { name: "Try again" });

    // Assert
    expect(tryAgain).toBeNull();
    expect(screen.getAllByTestId("snap-actions")).toHaveLength(1);
    expect(screen.getByTestId("snap-later").textContent).toBe("Rescan later");
    expect(screen.getByRole("button", { name: "Unmark" })).toBeTruthy();
  });

  test("lists what it did step by step, and the run's metrics", () => {
    // Arrange
    const trace = [
      { step: "Found the card", detail: "Outline from the edge finder (0.91).", tone: "ok" as const, ms: 12 },
      { step: "Decision", detail: "Added Lightning Bolt.", tone: "ok" as const },
    ];

    // Act
    show([item(1, { at: 0, status: "added", option: bolt, ms: 3000, trace, turned: true, timings: { read: { ms: 800 } } })], {
      debug: true,
    });

    // Assert
    expect(screen.getByTestId("snap-trace").textContent).toContain("turned it right side up");
    expect(screen.getAllByTestId("snap-trace-step").map((n) => n.textContent)).toEqual([
      "✓Found the card (12 ms): Outline from the edge finder (0.91).",
      "✓Decision: Added Lightning Bolt.",
    ]);
    expect(screen.getByTestId("snap-metrics").textContent).toContain("100% added on their own");
    expect(screen.getByTestId("snap-metrics").textContent).toContain("read 800 ms");
  });

  test("without the debug view: no step list or per-step times, just the summary", () => {
    // Arrange
    const trace = [{ step: "Decision", detail: "Added Lightning Bolt.", tone: "ok" as const }];

    // Act
    show([item(1, { at: 0, status: "added", option: bolt, ms: 3000, trace, timings: { read: { ms: 800 } } })]);

    // Assert
    expect(screen.queryByTestId("snap-trace")).toBeNull();
    expect(screen.getByTestId("snap-metrics").textContent).toContain("100% added on their own");
    expect(screen.getByTestId("snap-metrics").textContent).not.toContain("read 800 ms");
  });
});
