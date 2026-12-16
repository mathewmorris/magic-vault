/**
 * @jest-environment jsdom
 */
import { render } from "@testing-library/react";
import { useLockPageScroll } from "./useLockPageScroll";

function Panel() {
  useLockPageScroll();
  return <aside>Add cards</aside>;
}

function screenIs(phone: boolean) {
  window.matchMedia = ((query: string) => ({ matches: phone, media: query })) as unknown as typeof window.matchMedia;
}

describe("useLockPageScroll", () => {
  beforeEach(() => {
    document.body.removeAttribute("style");
    window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
    Object.defineProperty(window, "scrollY", { value: 420, configurable: true });
  });

  it("pins the page on a phone and puts it back where it was on close", () => {
    // Arrange
    screenIs(true);

    // Act
    const { unmount } = render(<Panel />);

    // Assert
    expect(document.body.style.position).toBe("fixed");
    expect(document.body.style.top).toBe("-420px");

    unmount();
    expect(document.body.style.position).toBe("");
    expect(window.scrollTo).toHaveBeenCalledWith(0, 420);
  });

  it("leaves bigger screens free to scroll", () => {
    screenIs(false);

    render(<Panel />);

    expect(document.body.style.position).toBe("");
  });
});
