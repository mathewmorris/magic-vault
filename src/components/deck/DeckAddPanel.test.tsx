/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import DeckAddPanel from "./DeckAddPanel";

const cards = [
  {
    id: "sol-ring",
    name: "Sol Ring",
    rarity: "uncommon",
    set: "c21",
    set_name: "Commander 2021",
    collector_number: "263",
    released_at: "2021-04-23",
    image_uris: null,
    card_faces: null,
  },
];

const page = <T,>(items: T[]) => ({
  data: { pages: [{ items, nextCursor: null }] },
  isError: false,
  isFetching: false,
  isLoading: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: jest.fn(),
});

jest.mock("~/utils/api", () => ({
  api: {
    card: {
      addNames: {
        useInfiniteQuery: () =>
          page([{ key: "Sol Ring", name: "Sol Ring", printings: 1, set: null, number: null, card: cards[0] }]),
      },
      printings: {
        useInfiniteQuery: () => page(cards),
      },
      owned: {
        useQuery: () => ({ data: undefined }),
      },
    },
  },
}));

jest.mock("next/image", () => ({
  __esModule: true,
  default: () => null,
}));

function renderPanel(onAdd: jest.Mock, onUndo = jest.fn()) {
  render(
    <DeckAddPanel
      format="commander"
      boards={["main"]}
      inDeck={new Map()}
      onAdd={onAdd}
      onUndo={onUndo}
      onClose={jest.fn()}
    />,
  );
  return screen.getByRole<HTMLInputElement>("searchbox", { name: "Card name" });
}

/** Types, picks the card name, and waits for its printings. */
async function search(box: HTMLInputElement, text: string) {
  fireEvent.change(box, { target: { value: text } });
  fireEvent.click(await screen.findByRole("button", { name: "Pick a printing of Sol Ring" }, { timeout: 2000 }));
  await screen.findByRole("button", { name: /^Add Sol Ring/ });
}

test("clears the box after a card is added and keeps focus there", async () => {
  const onAdd = jest.fn(() => Promise.resolve({}));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));

  expect(onAdd).toHaveBeenCalledWith("sol-ring", "main");
  await waitFor(() => expect(box.value).toBe(""));
  expect(document.activeElement).toBe(box);
  expect(screen.getByText(/Added Sol Ring \(C21 263\) to Main/)).toBeTruthy();
  // Back to the empty box, ready for the next card name.
  expect(screen.queryByRole("button", { name: /^Add Sol Ring/ })).toBeNull();
});

test("keeps the search when the add fails", async () => {
  const onAdd = jest.fn(() => Promise.reject(new Error("nope")));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));

  await waitFor(() => expect(screen.queryByText(/Added Sol Ring/)).toBeNull());
  await waitFor(() => expect(box.value).toBe("sol ring"));
  expect(screen.getByRole("button", { name: /^Add Sol Ring/ })).toBeTruthy();
});

test("empties the box on the tap itself, before the add lands", async () => {
  // A slow add: on a phone, waiting for the answer let the keyboard touch the
  // box first, and then it never cleared (Reid, Dec 19).
  const onAdd = jest.fn(() => new Promise<void>(() => undefined));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));

  expect(box.value).toBe("");
  expect(document.activeElement).toBe(box);
  expect(screen.queryByRole("button", { name: /^Add Sol Ring/ })).toBeNull();
});

test("a failed add leaves new typing alone", async () => {
  let fail: () => void = () => undefined;
  const onAdd = jest.fn(
    () =>
      new Promise<void>((_, reject) => {
        fail = () => reject(new Error("nope"));
      }),
  );
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  fireEvent.change(box, { target: { value: "arcane" } });
  await act(() => {
    fail();
    return Promise.resolve();
  });

  expect(box.value).toBe("arcane");
});

test("leaves new typing alone if the add lands after it", async () => {
  let finish: () => void = () => undefined;
  const onAdd = jest.fn(() => new Promise<object>((resolve) => {
    finish = () => resolve({});
  }));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  fireEvent.change(box, { target: { value: "arcane" } });
  await act(() => {
    finish();
    return Promise.resolve();
  });

  expect(box.value).toBe("arcane");
});

test("says which copy of yours the add used, and Undo gives that copy back", async () => {
  const copies = { actionId: "action-1", used: ["C21 263"], freed: [], elsewhere: [] };
  const onUndo = jest.fn();
  const box = renderPanel(jest.fn(() => Promise.resolve({ copies })), onUndo);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  expect((await screen.findByTestId("add-panel-copy")).textContent).toBe("Used your C21 263.");
  fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));

  expect(onUndo).toHaveBeenCalledWith("sol-ring", "main", copies);
  expect(screen.queryByTestId("add-panel-copy")).toBeNull();
});
