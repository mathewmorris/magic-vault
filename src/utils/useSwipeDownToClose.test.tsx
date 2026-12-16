/**
 * @jest-environment jsdom
 */
import { render } from "@testing-library/react";
import { CLOSE_DISTANCE, useSwipeDownToClose } from "./useSwipeDownToClose";

function Sheet({ onClose }: { onClose: () => void }) {
  const ref = useSwipeDownToClose(onClose);
  return (
    <aside ref={ref} aria-label="Add cards">
      <h2>Add cards</h2>
      <input aria-label="Card name" />
      <div data-testid="list">results</div>
    </aside>
  );
}

function screenIs(sheet: boolean) {
  window.matchMedia = ((query: string) => ({ matches: sheet, media: query })) as unknown as typeof window.matchMedia;
}

function swipe(target: Element, down: number, sideways = 0) {
  const at = (y: number, x = 0) => ({ touches: [{ clientX: x, clientY: y }] });
  target.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), at(100)));
  target.dispatchEvent(Object.assign(new Event("touchmove", { bubbles: true }), at(100 + down, sideways)));
  target.dispatchEvent(Object.assign(new Event("touchend", { bubbles: true }), { touches: [] }));
}

describe("useSwipeDownToClose", () => {
  it("closes the sheet on a long swipe down", () => {
    // Arrange
    screenIs(true);
    const onClose = jest.fn();
    const { getByRole } = render(<Sheet onClose={onClose} />);

    // Act
    swipe(getByRole("heading"), CLOSE_DISTANCE + 10);

    // Assert
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("springs back on a short swipe", () => {
    screenIs(true);
    const onClose = jest.fn();
    const { getByRole } = render(<Sheet onClose={onClose} />);

    swipe(getByRole("heading"), 20);

    expect(onClose).not.toHaveBeenCalled();
    expect(getByRole("complementary").style.transform).toBe("");
  });

  it("ignores a sideways swipe", () => {
    screenIs(true);
    const onClose = jest.fn();
    const { getByRole } = render(<Sheet onClose={onClose} />);

    swipe(getByRole("heading"), CLOSE_DISTANCE + 10, 400);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves a swipe in the text box alone", () => {
    screenIs(true);
    const onClose = jest.fn();
    const { getByLabelText } = render(<Sheet onClose={onClose} />);

    swipe(getByLabelText("Card name"), CLOSE_DISTANCE + 10);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("does nothing on a wide screen", () => {
    screenIs(false);
    const onClose = jest.fn();
    const { getByRole } = render(<Sheet onClose={onClose} />);

    swipe(getByRole("heading"), CLOSE_DISTANCE + 10);

    expect(onClose).not.toHaveBeenCalled();
  });
});
