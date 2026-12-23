/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { KEEP_IN_PLACE_MS, useKeepTappedInPlace } from "./useKeepTappedInPlace";

let resize: () => void = () => undefined;
let observed: Element[] = [];

class FakeResizeObserver {
  constructor(callback: () => void) {
    resize = callback;
  }
  observe = jest.fn((el: Element) => {
    observed.push(el);
  });
  unobserve = jest.fn((el: Element) => {
    observed = observed.filter((item) => item !== el);
  });
  disconnect = jest.fn();
}

function List({ enabled = true }: { enabled?: boolean }) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useKeepTappedInPlace(root, enabled);
  return (
    <section ref={setRoot}>
      <ul>
        <li data-testid="row">
          <button type="button">+</button>
        </li>
      </ul>
    </section>
  );
}

/** A card tile: the + row is the anchor, inside a band whose lines above it can change. */
function Tile() {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useKeepTappedInPlace(root, true);
  return (
    <section ref={setRoot}>
      <ul>
        <li>
          <div data-testid="band">
            <p>own 1 of 2</p>
            <div data-keep-in-place data-testid="controls">
              <button type="button">+</button>
            </div>
          </div>
        </li>
      </ul>
    </section>
  );
}

function placeRow(row: Element, top: number) {
  row.getBoundingClientRect = () => ({ top }) as DOMRect;
}

describe("useKeepTappedInPlace", () => {
  const scrollBy = jest.fn();

  beforeEach(() => {
    scrollBy.mockReset();
    resize = () => undefined;
    observed = [];
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("scrolls by however far the tapped row was pushed", () => {
    // Arrange
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    // Act
    fireEvent.click(getByRole("button"));
    placeRow(row, 324);
    act(() => resize());

    // Assert
    expect(scrollBy).toHaveBeenCalledWith(0, 24);
  });

  it("does nothing when the row didn't move", () => {
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    act(() => resize());

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("lets go once you scroll yourself", () => {
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    fireEvent.touchMove(window);
    placeRow(row, 360);
    act(() => resize());

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("holds on when Escape closes a menu", () => {
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    fireEvent.keyDown(window, { key: "Escape" });
    placeRow(row, 340);
    act(() => resize());

    expect(scrollBy).toHaveBeenCalledWith(0, 40);
  });

  it("lets go when a key scrolls the page", () => {
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    fireEvent.keyDown(window, { key: "PageDown" });
    placeRow(row, 340);
    act(() => resize());

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("lets go after a few seconds", () => {
    const { getByTestId, getByRole } = render(<List />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    jest.advanceTimersByTime(KEEP_IN_PLACE_MS + 1);
    placeRow(row, 360);
    act(() => resize());

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("stays off when the flag is off", () => {
    const { getByTestId, getByRole } = render(<List enabled={false} />);
    const row = getByTestId("row");
    placeRow(row, 300);

    fireEvent.click(getByRole("button"));
    placeRow(row, 360);
    act(() => resize());

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the + row under your thumb when a line above it in the card changes", () => {
    // Arrange
    const { getByTestId, getByRole } = render(<Tile />);
    const controls = getByTestId("controls");
    placeRow(controls, 400);

    // Act: the badge line above drops a line; only the card's band changes size.
    fireEvent.click(getByRole("button"));
    placeRow(controls, 376);
    act(() => resize());

    // Assert
    expect(observed).toContain(getByTestId("band"));
    expect(scrollBy).toHaveBeenCalledWith(0, -24);
  });
});
