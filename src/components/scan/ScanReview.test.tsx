/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";

import type { StagedCard } from "~/utils/scan/stagedScans";
import type { ScanCollection } from "~/utils/scan/useScanCollection";
import ScanReview from "./ScanReview";

jest.mock("~/utils/api", () => ({ api: {} }));

const addAll = jest.fn(() => Promise.resolve());
const setFinish = jest.fn();
const setCommander = jest.fn();
const swapStaged = jest.fn();
const unstage = jest.fn();

function card(key: string, overrides: Partial<StagedCard> = {}): StagedCard {
  return {
    key,
    cardId: `card-${key}`,
    name: "Lightning Bolt",
    collectionId: "burn",
    collectionName: "Burn",
    imageUrl: null,
    finish: "nonfoil",
    finishes: ["nonfoil", "foil"],
    ...overrides,
  };
}

function renderReview(staged: StagedCard[], overrides: Partial<ScanCollection> = {}) {
  const scan = {
    review: true,
    staged,
    stagedDecks: [{ key: "d1", id: null, name: "Goblins" }],
    committed: [],
    collectionName: "Burn",
    addAll,
    addingAll: false,
    addAllError: null,
    setFinish,
    setCommander,
    swapStaged,
    unstage,
    ...overrides,
  } as unknown as ScanCollection;
  return render(<ScanReview scan={scan} />);
}

beforeEach(() => jest.clearAllMocks());

test("lists what's waiting, newest first, and Add all adds them", () => {
  // Arrange
  renderReview([card("a", { name: "Shock" }), card("b")]);

  // Act
  fireEvent.click(screen.getByRole("button", { name: "Add all to Burn" }));

  // Assert
  expect(screen.getByText(/To add: 2 cards/)).toBeTruthy();
  expect(screen.getAllByTestId("scan-review-row").map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Lightning Bolt/),
    expect.stringMatching(/^Shock/),
  ]);
  expect(addAll).toHaveBeenCalledTimes(1);
});

test("a guess is marked and can be swapped for one of the others", () => {
  // Arrange
  const other = { id: "bolt-m11", name: "Lightning Bolt", score: 0.8, imageUrl: null, detail: "M11 #149" };
  renderReview([card("a", { guess: { tier: "guess", options: [other] } })]);
  const row = screen.getByTestId("scan-review-row");

  // Act
  fireEvent.click(within(row).getByRole("button", { name: "Wrong card?" }));
  fireEvent.click(within(row).getByRole("button", { name: /M11 #149/ }));

  // Assert
  expect(within(row).getByText("Best guess")).toBeTruthy();
  expect(screen.getByText(/1 guess to check/)).toBeTruthy();
  expect(swapStaged).toHaveBeenCalledWith("a", other);
});

test("foil, commander and remove change just that card", () => {
  // Arrange
  renderReview([card("a", { deckKey: "d1", board: "main" }), card("b", { finishes: ["nonfoil"] })]);
  const [plainOnly, deckCard] = screen.getAllByTestId("scan-review-row"); // newest first

  // Act
  fireEvent.click(within(deckCard!).getByRole("button", { name: "Foil" }));
  fireEvent.click(within(deckCard!).getByRole("button", { name: "Commander" }));
  fireEvent.click(within(plainOnly!).getByRole("button", { name: "Remove" }));

  // Assert
  expect(within(deckCard!).getByText("For Goblins")).toBeTruthy();
  expect(within(plainOnly!).queryByRole("button", { name: "Foil" })).toBeNull();
  expect(within(plainOnly!).queryByRole("button", { name: "Commander" })).toBeNull();
  expect(setFinish).toHaveBeenCalledWith("a", "foil");
  expect(setCommander).toHaveBeenCalledWith("a", true);
  expect(unstage).toHaveBeenCalledWith("b");
});

test("a failed Add all says so, and an empty list shows nothing", () => {
  const { unmount } = renderReview([card("a")], { addAllError: "Network down" } as Partial<ScanCollection>);
  expect(screen.getByRole("alert").textContent).toMatch(/Network down/);
  unmount();

  const { container } = renderReview([]);
  expect(container.textContent).toBe("");
});
