/**
 * @jest-environment jsdom
 */
import { renderHook, waitFor } from "@testing-library/react";

import type { RunAdd } from "./deckRun";
import { useRunDeckSync } from "./useRunDeckSync";

type DeckInput = { deckId: string; cardId: string; board: string };
const mockAdd = jest.fn<Promise<unknown>, [DeckInput]>(() => Promise.resolve({}));
const mockRemove = jest.fn<Promise<unknown>, [DeckInput]>(() => Promise.resolve({}));

jest.mock("~/utils/api", () => ({
  api: {
    deck: {
      addCard: { useMutation: () => ({ mutateAsync: mockAdd }) },
      removeCard: { useMutation: () => ({ mutateAsync: mockRemove }) },
    },
  },
}));

const add = (cardId: string, at = 1): RunAdd => ({ cardId, at });

beforeEach(() => {
  mockAdd.mockReset();
  mockAdd.mockImplementation(() => Promise.resolve({}));
  mockRemove.mockReset();
  mockRemove.mockImplementation(() => Promise.resolve({}));
});

describe("useRunDeckSync", () => {
  test("puts each copy the run adds on the deck's main board, one at a time", async () => {
    // Arrange
    const { rerender, result } = renderHook(({ adds }) => useRunDeckSync("deck-1", adds), {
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
    const { rerender } = renderHook(({ adds }) => useRunDeckSync("deck-1", adds), {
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
    const { rerender, result } = renderHook(({ adds }) => useRunDeckSync("deck-1", adds), {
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

  test("does nothing without a deck", async () => {
    // Arrange, Act
    renderHook(() => useRunDeckSync(null, [add("elf")]));

    // Assert
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockAdd).not.toHaveBeenCalled();
  });
});
