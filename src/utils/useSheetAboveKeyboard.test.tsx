/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import { useSheetAboveKeyboard } from "./useSheetAboveKeyboard";

function Sheet() {
  const ref = useSheetAboveKeyboard();
  return (
    <aside ref={ref} aria-label="Add cards">
      <input aria-label="Card name" />
    </aside>
  );
}

/** A stand-in for Safari's visualViewport: the part of the page that's showing. */
function fakeScreen(height: number, offsetTop = 0) {
  const target = new EventTarget() as EventTarget & { height: number; offsetTop: number };
  target.height = height;
  target.offsetTop = offsetTop;
  Object.defineProperty(window, "visualViewport", { value: target, configurable: true });
  return target;
}

function screenIs(sheet: boolean) {
  window.matchMedia = ((query: string) => ({ matches: sheet, media: query })) as unknown as typeof window.matchMedia;
}

function aside(container: HTMLElement) {
  const sheet = container.querySelector("aside");
  if (!sheet) throw new Error("no sheet");
  return sheet;
}

describe("useSheetAboveKeyboard", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
  });

  it("sits the sheet on top of the keyboard, no taller than what's left of the screen", () => {
    // Arrange
    screenIs(true);
    const screen = fakeScreen(844);
    const { container } = render(<Sheet />);
    expect(aside(container).style.bottom).toBe("");

    // Act: the keyboard comes up and covers 336px.
    act(() => {
      screen.height = 508;
      screen.dispatchEvent(new Event("resize"));
    });

    // Assert
    expect(aside(container).style.bottom).toBe("336px");
    expect(aside(container).style.height).toBe("min(75vh, 496px)");
    expect(aside(container).dataset.keyboard).toBe("up");
  });

  it("follows Safari sliding the screen up while the keyboard is open", () => {
    screenIs(true);
    const screen = fakeScreen(508);
    const { container } = render(<Sheet />);
    expect(aside(container).style.bottom).toBe("336px");

    // Safari slides the showing part down the page by 120px.
    act(() => {
      screen.offsetTop = 120;
      screen.dispatchEvent(new Event("scroll"));
    });

    expect(aside(container).style.bottom).toBe("216px");
  });

  it("goes back to its own size when the keyboard closes or the panel closes", () => {
    screenIs(true);
    const screen = fakeScreen(508);
    const { container, unmount } = render(<Sheet />);
    const sheet = aside(container);
    expect(sheet.style.bottom).toBe("336px");

    act(() => {
      screen.height = 844;
      screen.dispatchEvent(new Event("resize"));
    });
    expect(sheet.style.bottom).toBe("");
    expect(sheet.style.height).toBe("");

    act(() => {
      screen.height = 508;
      screen.dispatchEvent(new Event("resize"));
    });
    unmount();
    expect(sheet.style.bottom).toBe("");
    expect(sheet.dataset.keyboard).toBeUndefined();
  });

  it("ignores a toolbar settling at the bottom", () => {
    screenIs(true);
    fakeScreen(800);
    const { container } = render(<Sheet />);
    expect(aside(container).style.bottom).toBe("");
  });

  it("does nothing on a wide screen, where the panel isn't a sheet", () => {
    screenIs(false);
    fakeScreen(508);
    const { container } = render(<Sheet />);
    expect(aside(container).style.bottom).toBe("");
  });
});
