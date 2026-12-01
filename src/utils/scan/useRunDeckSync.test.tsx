/**
 * @jest-environment jsdom
 */
import { renderHook, waitFor } from "@testing-library/react";

import type { RunAdd } from "./deckRun";
import { useRunDeckSync } from "./useRunDeckSync";

type DeckInput = { deckId: string; cardId: string; board: string };
const mockAdd = jest.fn<Promise<unknown>, [DeckInput]>(() => Promise.resolve({}));
const mockRemove = jest.fn<Promise<unknown>, [DeckInput]>(() => Promise.resolve({}));
const mockCreate = jest.fn<Promise<{ id: string }>, [{ name: string; format: string }]>(() =>
  Promise.resolve({ id: "new-deck" }),
);

jest.mock("~/utils/api", () => ({
  api: {
    deck: {
      create: { useMutation: () => ({ mutateAsync: mockCreate }) },
      addCard: { useMutation: () => ({ mutateAsync: mockAdd }) },
      removeCard: { useMutation: () => ({ mutateAsync: mockRemove }) },
    },
  },
}));

const add = (cardId: string, at = 1): RunAdd => ({ cardId, at });
const ELVES = { key: "deck-1", id: "deck-1", name: "Elves" };

beforeEach(() => {
  mockAdd.mockReset();
  mockAdd.mockImplementation(() => Promise.resolve({}));
  mockRemove.mockReset();
  mockRemove.mockImplementation(() => Promise.resolve({}));
  mockCreate.mockClear();
});

describe("useRunDeckSync", () => {
  test("puts each copy the run adds on the deck's main board, one at a time", async () => {
    // Arrange
    const { rerender, result } = renderHook(({ adds }) => useRunDeckSync(ELVES, adds), {
      initialProps: { adds: [add("elf")] },
    });

    // Act
    rerender({ adds: [add("elf"), add("bolt"), add("elf")] });

    // Assert
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(3));
    expect(mockAdd.mock.calls.map(([input]) => input)).toEqual([
      { deckId: "deck-1", cardId: "elf", board: "main" },
      { deckId: "deck-1", cardId: "elf", board: "main" },
      { deckId: "deck-1", cardId: "bolt", board: "main" },
    ]);
    await waitFor(() => expect(result.current.syncing).toBe(false));
    expect(result.current.error).toBeNull();
  });

  test("takes a copy back out when the run drops it", async () => {
    // Arrange
    const { rerender } = renderHook(({ adds }) => useRunDeckSync(ELVES, adds), {
      initialProps: { adds: [add("elf"), add("bolt")] },
    });
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(2));

    // Act
    rerender({ adds: [add("elf")] });

    // Assert
    await waitFor(() => expect(mockRemove).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt", board: "main" }));
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  test("a failed add shows, and is tried again on the next change", async () => {
    // Arrange
    mockAdd.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    const { rerender, result } = renderHook(({ adds }) => useRunDeckSync(ELVES, adds), {
      initialProps: { adds: [add("elf")] },
    });
    await waitFor(() => expect(result.current.error).toBe("offline"));

    // Act
    rerender({ adds: [add("elf"), add("bolt")] });

    // Assert
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(3));
    expect(mockAdd.mock.calls.map(([input]) => input.cardId)).toEqual(["elf", "elf", "bolt"]);
    await waitFor(() => expect(result.current.error).toBeNull());
  });

  test("a new deck is only made when the first card goes in, with its latest name", async () => {
    // Arrange
    const onCreated = jest.fn();
    const deck = { key: "run-1", id: null, name: "Deck run, Dec 1" };
    const { rerender } = renderHook(
      ({ name, adds }) => useRunDeckSync({ ...deck, name }, adds, onCreated),
      { initialProps: { name: deck.name, adds: [] as RunAdd[] } },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    const madeBeforeAnyCard = mockCreate.mock.calls.length;

    // Act
    rerender({ name: "Goblins", adds: [] });
    rerender({ name: "Goblins", adds: [add("goblin"), add("goblin")] });

    // Assert
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(2));
    expect(madeBeforeAnyCard).toBe(0);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith({ name: "Goblins", format: "commander" });
    expect(onCreated).toHaveBeenCalledWith("new-deck");
    expect(mockAdd.mock.calls.map(([input]) => input.deckId)).toEqual(["new-deck", "new-deck"]);
  });

  test("does nothing without a deck", async () => {
    // Arrange, Act
    renderHook(() => useRunDeckSync(null, [add("elf")]));

    // Assert
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockAdd).not.toHaveBeenCalled();
  });
});
