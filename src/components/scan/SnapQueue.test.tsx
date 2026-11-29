/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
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

function show(items: SnapItem[]) {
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
