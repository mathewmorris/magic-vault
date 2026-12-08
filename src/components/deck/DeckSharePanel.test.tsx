/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";

import DeckSharePanel from "./DeckSharePanel";

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
});

const renderPanel = (shared: boolean, onChange = jest.fn()) =>
  render(
    <DeckSharePanel
      deckId="deck456"
      deckName="Muldrotha"
      shared={shared}
      pending={false}
      onChange={onChange}
      onClose={jest.fn()}
    />,
  );

test("an unshared deck has the switch off and no link to copy", () => {
  const onChange = jest.fn();
  renderPanel(false, onChange);

  const toggle = screen.getByRole("switch", { name: "Let friends with the link see it" });
  expect((toggle as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByRole("button", { name: /copy link/i })).toBeNull();

  fireEvent.click(toggle);
  expect(onChange).toHaveBeenCalledWith(true);
});

test("a shared deck shows the switch on and its link to copy", () => {
  renderPanel(true);

  expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole("button", { name: /copy link/i })).toBeTruthy();
  expect(screen.getByText(/they can't change a thing/)).toBeTruthy();
});
