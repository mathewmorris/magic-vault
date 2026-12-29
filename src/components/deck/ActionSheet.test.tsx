/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";

import ActionSheet, { type SheetGroup } from "./ActionSheet";

// jsdom has no modal dialogs yet.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

function sheet(groups: SheetGroup[], onClose = jest.fn()) {
  const view = render(<ActionSheet label="More actions" title="Muldrotha" groups={groups} onClose={onClose} />);
  return { ...view, onClose, dialog: screen.getByRole("dialog", { name: "More actions" }) };
}

test("a tap on a row closes the sheet, then runs it", () => {
  const calls: string[] = [];
  const onClose = jest.fn(() => void calls.push("close"));
  const { dialog } = sheet(
    [{ actions: [{ label: "Share", icon: null, status: "On", onSelect: () => void calls.push("share") }] }],
    onClose,
  );
  expect(within(dialog).getByText("Muldrotha")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Share/ }));
  expect(calls).toEqual(["close", "share"]);
});

test("a group with nothing in it leaves no heading behind", () => {
  const { dialog } = sheet([
    { heading: "Export", actions: [] },
    { actions: [{ label: "Delete deck", icon: null, danger: true, onSelect: jest.fn() }] },
  ]);
  expect(within(dialog).queryByText("Export")).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Delete deck" })).toBeTruthy();
});

test("Close and the backdrop both close it, a tap on its content doesn't", () => {
  const { dialog, onClose } = sheet([{ actions: [{ label: "Share", icon: null, onSelect: jest.fn() }] }]);
  fireEvent.click(within(dialog).getByText("Muldrotha"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(dialog);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("the page behind holds still while it's open and scrolls again after", () => {
  const { unmount } = sheet([]);
  expect(document.documentElement.style.overflow).toBe("hidden");
  unmount();
  expect(document.documentElement.style.overflow).toBe("");
});
