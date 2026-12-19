/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";

import AddToPicker from "./AddToPicker";

const success = jest.fn();
const error = jest.fn();
jest.mock("~/components/toast", () => ({ useToast: () => ({ success, error, info: jest.fn() }) }));

type MutateOptions = { onSuccess?: () => void };
const addToCollection = jest.fn((_input: unknown, options?: MutateOptions) => options?.onSuccess?.());
const addToDeck = jest.fn((_input: unknown, options?: MutateOptions) => options?.onSuccess?.());
const invalidate = jest.fn();
let collections: { id: string; name: string | null }[] = [];
let decks: { id: string; name: string; format: string }[] = [];

jest.mock("~/utils/api", () => ({
  api: {
    useUtils: () => ({
      card: { owned: { invalidate }, copiesByPrinting: { invalidate } },
      collection: { invalidate },
      deck: { invalidate },
    }),
    collection: {
      getAll: { useQuery: () => ({ data: collections, isLoading: false, isError: false }) },
      addCard: { useMutation: () => ({ mutate: addToCollection, isLoading: false }) },
    },
    deck: {
      getAll: { useQuery: () => ({ data: decks, isLoading: false, isError: false }) },
      addCard: { useMutation: () => ({ mutate: addToDeck, isLoading: false }) },
    },
  },
}));

beforeEach(() => {
  collections = [
    { id: "c1", name: "Trade binder" },
    { id: "c2", name: null },
  ];
  decks = [
    { id: "d1", name: "Elves", format: "modern" },
    { id: "d2", name: "Muldrotha", format: "commander" },
  ];
});

function open(props: Partial<Parameters<typeof AddToPicker>[0]> = {}) {
  render(<AddToPicker cardId="sol-ring" cardName="Sol Ring" {...props} />);
  fireEvent.click(screen.getByRole("button", { name: props.label ?? "Add Sol Ring" }));
  return screen.getByRole("dialog", { name: "Add Sol Ring" });
}

test("adds one copy to the picked collection and says where it went", () => {
  const dialog = open();

  fireEvent.click(within(dialog).getByRole("button", { name: "Trade binder" }));

  expect(addToCollection).toHaveBeenCalledWith({ collectionId: "c1", cardId: "sol-ring" }, expect.anything());
  expect(success).toHaveBeenCalledWith("Added Sol Ring to Trade binder");
  expect(invalidate).toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("names collections that have no name", () => {
  const dialog = open();
  expect(within(dialog).getByRole("button", { name: "Untitled collection" })).toBeTruthy();
});

test("adds to a deck's main board, or its sideboard when picked", () => {
  let dialog = open();
  fireEvent.click(within(dialog).getByRole("button", { name: "Elves" }));
  expect(addToDeck).toHaveBeenLastCalledWith({ deckId: "d1", cardId: "sol-ring", board: "main" }, expect.anything());
  expect(success).toHaveBeenLastCalledWith("Added Sol Ring to Elves");

  fireEvent.click(screen.getByRole("button", { name: "Add Sol Ring" }));
  dialog = screen.getByRole("dialog", { name: "Add Sol Ring" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Sideboard" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Elves" }));
  expect(addToDeck).toHaveBeenLastCalledWith({ deckId: "d1", cardId: "sol-ring", board: "side" }, expect.anything());
  expect(success).toHaveBeenLastCalledWith("Added Sol Ring to Elves (sideboard)");
});

test("hides decks whose format has no sideboard while Sideboard is picked", () => {
  const dialog = open();
  expect(within(dialog).getByRole("button", { name: "Muldrotha" })).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Sideboard" }));
  expect(within(dialog).queryByRole("button", { name: "Muldrotha" })).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Elves" })).toBeTruthy();

  decks = [{ id: "d2", name: "Muldrotha", format: "commander" }];
  fireEvent.click(within(dialog).getByRole("button", { name: "Main" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Sideboard" }));
  expect(within(dialog).getByText("None of your decks play with a sideboard.")).toBeTruthy();
});

test("can show only collections or only decks", () => {
  render(
    <>
      <AddToPicker cardId="sol-ring" cardName="Sol Ring" show="collections" label="Add to collection" />
      <AddToPicker cardId="sol-ring" cardName="Sol Ring" show="decks" label="Add to deck" />
    </>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Add to collection" }));
  let dialog = screen.getByRole("dialog", { name: "Add Sol Ring" });
  expect(within(dialog).getByRole("region", { name: "Collections" })).toBeTruthy();
  expect(within(dialog).queryByRole("region", { name: "Decks" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Add to deck" }));
  dialog = screen.getByRole("dialog", { name: "Add Sol Ring" });
  expect(within(dialog).getByRole("region", { name: "Decks" })).toBeTruthy();
  expect(within(dialog).queryByRole("region", { name: "Collections" })).toBeNull();
});

test("points to making one when there are none", () => {
  collections = [];
  decks = [];
  const dialog = open();
  expect(within(dialog).getByRole("link", { name: "Make one" }).getAttribute("href")).toBe("/collection/create");
  expect(within(dialog).getByRole("link", { name: "Start one" }).getAttribute("href")).toBe("/decks");
});

test("Escape closes it", () => {
  open();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
