/**
 * @jest-environment jsdom
 */
import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import CountMenu, { DRAWER_QUERY, type CountMenuProps } from "./CountMenu";

const card = { cardId: "bolt", name: "Lightning Bolt", finish: "nonfoil" as const, need: 3 };

function renderMenu(overrides: Partial<CountMenuProps> = {}) {
  const props: CountMenuProps = {
    card,
    inTarget: 2,
    where: "Trade binder",
    busy: false,
    onAdd: jest.fn(),
    onTakeOne: jest.fn(() => Promise.resolve()),
    onRemoveFromDeck: jest.fn(),
    className: "pill",
    children: "own 1 of 4",
    ...overrides,
  };
  render(<CountMenu {...props} />);
  return props;
}

const open = () => fireEvent.click(screen.getByRole("button", { name: "Your Lightning Bolt copies" }));

afterEach(() => {
  // @ts-expect-error jsdom has no matchMedia; some tests add one.
  delete window.matchMedia;
});

describe("CountMenu", () => {
  test("the pill opens four buttons around it: +3, -1, +1 and remove", () => {
    const props = renderMenu();
    expect(screen.getByRole("button", { name: "Your Lightning Bolt copies" }).textContent).toBe("own 1 of 4");
    expect(screen.queryByRole("dialog")).toBeNull();
    open();

    const ring = screen.getByRole("dialog", { name: "Your Lightning Bolt copies" });
    fireEvent.click(within(ring).getByRole("button", { name: "Add 3 Lightning Bolt to Trade binder" }));
    expect(props.onAdd).toHaveBeenLastCalledWith(3);
    fireEvent.click(within(ring).getByRole("button", { name: "Add just one Lightning Bolt to Trade binder" }));
    expect(props.onAdd).toHaveBeenLastCalledWith(1);
    expect(within(ring).getByText("2 of this printing (non-foil) in Trade binder.")).toBeTruthy();

    fireEvent.click(within(ring).getByRole("button", { name: "Close your Lightning Bolt copies" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("-1 takes one copy out of the collection; remove takes the card off the deck", async () => {
    const props = renderMenu();
    open();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take one Lightning Bolt out of Trade binder" }));
      await Promise.resolve();
    });
    expect(props.onTakeOne).toHaveBeenCalledTimes(1);

    // No way to empty the collection from here (Mat, issue 206): -1 is it.
    expect(screen.queryByRole("button", { name: /^Remove every/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Lightning Bolt from the deck" }));
    expect(props.onRemoveFromDeck).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("no remove button without a deck to remove it from", () => {
    renderMenu({ onRemoveFromDeck: undefined });
    open();
    expect(screen.queryByRole("button", { name: /from the deck$/ })).toBeNull();
  });

  test("with none of this printing in the collection, -1 and remove are off", () => {
    renderMenu({ inTarget: 0 });
    open();
    expect(screen.getByRole("button", { name: /^Take one/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Remove Lightning Bolt from the deck" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: /^Add just one/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("None of this printing (non-foil) in Trade binder yet.")).toBeTruthy();
  });

  test("owning enough: no +N, and +1 adds another", () => {
    const props = renderMenu({ card: { ...card, need: 0 }, children: "own 4 of 4" });
    open();
    expect(screen.queryByRole("button", { name: /^Add \d+ Lightning Bolt/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add another Lightning Bolt to Trade binder" }));
    expect(props.onAdd).toHaveBeenCalledWith(1);
  });

  test("Escape closes it", () => {
    renderMenu();
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("on a phone it opens a bottom drawer with the same buttons", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query === DRAWER_QUERY,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    const props = renderMenu({ card: { ...card, finish: "foil" } });
    open();
    const drawer = screen.getByRole("dialog", { name: "Your Lightning Bolt copies" });
    expect(drawer.getAttribute("aria-modal")).toBe("true");
    expect(within(drawer).getByText("Foil · short 3")).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Add 3 Lightning Bolt to Trade binder" }));
    expect(props.onAdd).toHaveBeenCalledWith(3);
    expect(within(drawer).getByRole("button", { name: /^Take one/ })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Remove Lightning Bolt from the deck" })).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Close your Lightning Bolt copies" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
