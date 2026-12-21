/**
 * @jest-environment jsdom
 */
import { act, render, screen } from "@testing-library/react";
import MissingCardsBar from "./MissingCardsBar";
import { type CollectionTarget } from "./useCollectionTarget";

jest.mock("~/utils/api", () => ({ api: {} }));

let resize: () => void = () => undefined;

class FakeResizeObserver {
  constructor(callback: () => void) {
    resize = callback;
  }
  observe = jest.fn();
  disconnect = jest.fn();
}

const collection = {
  collections: [{ id: "c1", name: "Deck staples" }],
  loading: false,
  busy: false,
  target: "c1",
  setTarget: jest.fn(),
} as unknown as CollectionTarget;

/** jsdom has no layout, so say how tall the line is right now. */
function setHeight(el: HTMLElement, height: number) {
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: height });
}

describe("MissingCardsBar", () => {
  beforeEach(() => {
    resize = () => undefined;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  });

  it("keeps the height it grew to on a phone after nothing is missing", () => {
    // Arrange: one row when it first shows, then the picker wraps to two.
    const { rerender } = render(<MissingCardsBar missing={1} collection={collection} />);
    const bar = screen.getByRole("group", { name: "Missing cards" });
    setHeight(bar, 34);
    rerender(<MissingCardsBar missing={1} collection={collection} />);
    setHeight(bar, 81);
    act(() => resize());

    // Act: the last missing card gets covered and the text gets short.
    setHeight(bar, 34);
    rerender(<MissingCardsBar missing={0} collection={collection} />);

    // Assert
    expect(bar.textContent).toContain("Nothing missing now.");
    expect(bar.style.minHeight).toBe("81px");
  });

  it("keeps the collection picker up when nothing is missing and +1 is on", () => {
    render(<MissingCardsBar missing={0} collection={collection} addCopies />);
    const bar = screen.getByRole("group", { name: "Missing cards" });
    expect(bar.textContent).toContain("Tap +1 on a card to add another copy to");
    expect(screen.getByRole("combobox", { name: "Collection for missing cards" })).toBeTruthy();
  });

  it("hides the picker when nothing is missing and +1 is off", () => {
    render(<MissingCardsBar missing={0} collection={collection} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("never shrinks when the count goes down", () => {
    // Arrange
    const { rerender } = render(<MissingCardsBar missing={2} collection={collection} />);
    const bar = screen.getByRole("group", { name: "Missing cards" });
    setHeight(bar, 60);
    rerender(<MissingCardsBar missing={1} collection={collection} />);

    // Act
    setHeight(bar, 34);
    rerender(<MissingCardsBar missing={0} collection={collection} />);

    // Assert
    expect(bar.style.minHeight).toBe("60px");
  });
});
