/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";

import { useScanCollection } from "./useScanCollection";
import { readStaging, writeStaging } from "./stagedScans";

jest.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "user-1" } } }),
}));

let collectionsData: { id: string; name: string | null }[] | undefined = [];
const addCardMutate = jest.fn<Promise<unknown>, [{ collectionId: string; cardId: string }]>(() => Promise.resolve({}));
const createMutateAsync = jest.fn();
const invalidateAll = jest.fn();
const removeCardMutateAsync = jest.fn<Promise<unknown>, [{ collectionId: string; cardId: string }]>(() =>
  Promise.resolve({}),
);
const deckCreateMutateAsync = jest.fn<Promise<{ id: string }>, [{ name: string; format: string }]>(() =>
  Promise.resolve({ id: "deck-1" }),
);
const deckAddMutateAsync = jest.fn<Promise<unknown>, [{ deckId: string; cardId: string; board: string }]>(() =>
  Promise.resolve({}),
);

jest.mock("~/utils/api", () => ({
  api: {
    useUtils: () => ({
      collection: { getAll: { invalidate: invalidateAll }, cards: { invalidate: jest.fn() } },
      deck: { getAll: { invalidate: jest.fn() } },
    }),
    deck: {
      create: { useMutation: () => ({ mutateAsync: deckCreateMutateAsync }) },
      addCard: { useMutation: () => ({ mutateAsync: deckAddMutateAsync }) },
    },
    collection: {
      getAll: { useQuery: () => ({ data: collectionsData, isError: false }) },
      addCard: {
        useMutation: () => ({ mutateAsync: addCardMutate, reset: jest.fn(), isLoading: false, error: null }),
      },
      removeCard: {
        useMutation: () => ({ mutate: jest.fn(), mutateAsync: removeCardMutateAsync, isLoading: false, error: null }),
      },
      create: { useMutation: () => ({ mutateAsync: createMutateAsync, isLoading: false, error: null }) },
    },
  },
}));

beforeEach(() => {
  collectionsData = [];
  addCardMutate.mockReset();
  addCardMutate.mockImplementation(() => Promise.resolve({}));
  createMutateAsync.mockReset();
  invalidateAll.mockReset();
  removeCardMutateAsync.mockReset();
  removeCardMutateAsync.mockImplementation(() => Promise.resolve({}));
  window.localStorage.clear();
  deckCreateMutateAsync.mockClear();
  deckAddMutateAsync.mockReset();
  deckAddMutateAsync.mockImplementation(() => Promise.resolve({}));
});

describe("useScanCollection with no collections yet", () => {
  test("offers My collection and makes it on the first add", async () => {
    createMutateAsync.mockResolvedValue({ id: "new-1", name: "My collection" });
    const { result } = renderHook(() => useScanCollection(null));

    expect(result.current.collectionName).toBe("My collection");

    act(() => {
      void result.current.add({ id: "bolt", name: "Lightning Bolt" });
    });

    await waitFor(() => expect(addCardMutate).toHaveBeenCalled());
    expect(createMutateAsync).toHaveBeenCalledTimes(1);
    expect(createMutateAsync).toHaveBeenCalledWith({ name: "My collection", cards: [] });
    expect(addCardMutate.mock.calls[0]![0]).toEqual({ collectionId: "new-1", cardId: "bolt" });
    expect(invalidateAll).toHaveBeenCalled();
    await waitFor(() => expect(result.current.added).toHaveLength(1));
  });

  test("two quick adds make only one collection", async () => {
    let resolve: (value: { id: string; name: string }) => void = () => undefined;
    createMutateAsync.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useScanCollection(null));

    act(() => {
      void result.current.add({ id: "bolt", name: "Lightning Bolt" });
      void result.current.add({ id: "shock", name: "Shock" });
    });
    await act(() => {
      resolve({ id: "new-1", name: "My collection" });
      return Promise.resolve();
    });

    await waitFor(() => expect(addCardMutate).toHaveBeenCalledTimes(2));
    expect(createMutateAsync).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.added).toHaveLength(2));
  });

  test("uses an existing collection and makes none", async () => {
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null));

    await waitFor(() => expect(result.current.collectionName).toBe("Burn"));
    act(() => {
      void result.current.add({ id: "bolt", name: "Lightning Bolt" });
    });

    expect(createMutateAsync).not.toHaveBeenCalled();
    expect(addCardMutate.mock.calls[0]![0]).toEqual({ collectionId: "burn", cardId: "bolt" });
    await waitFor(() => expect(result.current.added).toHaveLength(1));
  });
});

describe("useScanCollection adds", () => {
  test("two adds made close together both land in the session list", async () => {
    // Arrange: the first add is still on its way when the second is made.
    collectionsData = [{ id: "burn", name: "Burn" }];
    let finishFirst: (value: unknown) => void = () => undefined;
    addCardMutate
      .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
      .mockImplementationOnce(() => Promise.resolve({}));
    const { result } = renderHook(() => useScanCollection(null));
    await waitFor(() => expect(result.current.collectionName).toBe("Burn"));

    // Act
    let first: Promise<boolean> = Promise.resolve(false);
    let second: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = result.current.add({ id: "bolt", name: "Lightning Bolt" });
      second = result.current.add({ id: "shock", name: "Shock" });
    });
    await act(async () => {
      finishFirst({});
      await Promise.all([first, second]);
    });

    // Assert
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(result.current.added.map((entry) => entry.cardId).sort()).toEqual(["bolt", "shock"]);
  });

  test("a failed add resolves false", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    addCardMutate.mockImplementationOnce(() => Promise.reject(new Error("nope")));
    const { result } = renderHook(() => useScanCollection(null));
    await waitFor(() => expect(result.current.collectionName).toBe("Burn"));

    // Act
    let outcome: Promise<boolean> = Promise.resolve(true);
    act(() => {
      outcome = result.current.add({ id: "bolt", name: "Lightning Bolt" });
    });

    // Assert
    await expect(outcome).resolves.toBe(false);
    expect(result.current.added).toEqual([]);
  });
});

describe("useScanCollection remove", () => {
  test("takes out the latest copy of that card, even with others added after it", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null));
    await waitFor(() => expect(result.current.collectionName).toBe("Burn"));
    for (const card of ["bolt", "shock", "bolt", "elf"]) {
      await act(async () => {
        await result.current.add({ id: card, name: card });
      });
    }

    // Act
    let outcome: Promise<boolean> = Promise.resolve(false);
    act(() => {
      outcome = result.current.remove("bolt");
    });

    // Assert
    await expect(outcome).resolves.toBe(true);
    expect(removeCardMutateAsync).toHaveBeenCalledWith({ collectionId: "burn", cardId: "bolt" });
    await waitFor(() =>
      expect(result.current.added.map((entry) => entry.cardId)).toEqual(["bolt", "shock", "elf"]),
    );
  });

  test("a card this session didn't add, or a failed removal, resolves false", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null));
    await waitFor(() => expect(result.current.collectionName).toBe("Burn"));
    await act(async () => {
      await result.current.add({ id: "bolt", name: "bolt" });
    });
    removeCardMutateAsync.mockImplementationOnce(() => Promise.reject(new Error("nope")));

    // Act
    const missing = result.current.remove("shock");
    const failed = result.current.remove("bolt");

    // Assert
    await expect(missing).resolves.toBe(false);
    await expect(failed).resolves.toBe(false);
    expect(result.current.added).toHaveLength(1);
  });
});

describe("useScanCollection with review on", () => {
  const bolt = { id: "bolt", name: "Lightning Bolt", score: 0.9, imageUrl: "bolt.jpg", finishes: ["nonfoil", "foil"] };

  test("adds go on the review list, not into the collection", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null, { review: true, suggestFinish: true }));
    await waitFor(() => expect(result.current.collectionId).toBe("burn"));

    // Act
    let ok = false;
    await act(async () => {
      ok = await result.current.add(bolt);
    });

    // Assert
    expect(ok).toBe(true);
    expect(addCardMutate).not.toHaveBeenCalled();
    expect(result.current.staged).toHaveLength(1);
    expect(result.current.staged[0]).toMatchObject({ cardId: "bolt", finish: "nonfoil", imageUrl: "bolt.jpg" });
    expect(result.current.added).toHaveLength(1);
    expect(readStaging("user-1").cards).toHaveLength(1);
  });

  test("without deck run v2 a card goes on with no finish, so the server picks as before", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null, { review: true, suggestFinish: false }));
    await waitFor(() => expect(result.current.collectionId).toBe("burn"));

    // Act
    await act(async () => {
      await result.current.add({ ...bolt, finish: "foil" });
    });

    // Assert
    expect(result.current.staged[0]?.finish).toBeNull();
  });

  test("the list comes back after a refresh, and undo and remove take cards off it", async () => {
    // Arrange
    writeStaging("user-1", {
      cards: [
        { key: "a", cardId: "elf", name: "Llanowar Elves", collectionId: "", collectionName: "", imageUrl: null, finish: null },
        { key: "b", cardId: "bolt", name: "Lightning Bolt", collectionId: "", collectionName: "", imageUrl: null, finish: null },
        { key: "c", cardId: "elf", name: "Llanowar Elves", collectionId: "", collectionName: "", imageUrl: null, finish: null },
      ],
      decks: [],
    });
    const { result } = renderHook(() => useScanCollection(null, { review: true }));
    await waitFor(() => expect(result.current.staged).toHaveLength(3));

    // Act
    act(() => result.current.undo());
    await act(async () => {
      await result.current.remove("elf");
    });

    // Assert
    expect(result.current.staged.map((card) => card.key)).toEqual(["b"]);
    expect(removeCardMutateAsync).not.toHaveBeenCalled();
  });

  test("Add all puts each card in the collection and the run's new deck, then clears the list", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null, { review: true }));
    await waitFor(() => expect(result.current.collectionId).toBe("burn"));
    act(() => result.current.setRunDeck({ key: "d1", id: null, name: "Elves" }));
    await act(async () => {
      await result.current.add(bolt);
      await result.current.add({ id: "elf", name: "Llanowar Elves" });
    });
    act(() => {
      result.current.setFinish(result.current.staged[0]!.key, "foil");
      result.current.setCommander(result.current.staged[1]!.key, true);
    });

    // Act
    await act(async () => {
      await result.current.addAll();
    });

    // Assert
    expect(deckCreateMutateAsync).toHaveBeenCalledTimes(1);
    expect(deckCreateMutateAsync).toHaveBeenCalledWith({ name: "Elves", format: "commander" });
    expect(addCardMutate.mock.calls.map(([input]) => input)).toEqual([
      { collectionId: "burn", cardId: "bolt", finish: "foil" },
      { collectionId: "burn", cardId: "elf" },
    ]);
    expect(deckAddMutateAsync.mock.calls.map(([input]) => input)).toEqual([
      { deckId: "deck-1", cardId: "bolt", board: "main" },
      { deckId: "deck-1", cardId: "elf", board: "commander" },
    ]);
    expect(result.current.staged).toEqual([]);
    expect(result.current.committed).toHaveLength(2);
    expect(result.current.added).toHaveLength(2);
    expect(readStaging("user-1").cards).toEqual([]);
  });

  test("a failed Add all keeps what's left, and trying again doesn't add a card twice", async () => {
    // Arrange
    collectionsData = [{ id: "burn", name: "Burn" }];
    const { result } = renderHook(() => useScanCollection(null, { review: true }));
    await waitFor(() => expect(result.current.collectionId).toBe("burn"));
    act(() => result.current.setRunDeck({ key: "d1", id: "deck-9", name: "Elves" }));
    await act(async () => {
      await result.current.add(bolt);
      await result.current.add({ id: "elf", name: "Llanowar Elves" });
    });
    deckAddMutateAsync.mockRejectedValueOnce(new Error("Deck is full"));

    // Act
    await act(async () => {
      await result.current.addAll();
    });
    const afterFailure = result.current.staged.map((card) => card.cardId);
    await act(async () => {
      await result.current.addAll();
    });

    // Assert
    expect(afterFailure).toEqual(["bolt", "elf"]);
    expect(addCardMutate).toHaveBeenCalledTimes(2);
    expect(deckCreateMutateAsync).not.toHaveBeenCalled();
    expect(deckAddMutateAsync).toHaveBeenCalledTimes(3);
    expect(result.current.addAllError).toBeNull();
    expect(result.current.staged).toEqual([]);
  });
});
