/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import AddCardsPanel from "./AddCardsPanel";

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

function renderPanel(onAdd: jest.Mock) {
  render(<AddCardsPanel collectionId="c1" owned={new Map()} onAdd={onAdd} onClose={jest.fn()} />);
  return screen.getByRole<HTMLInputElement>("searchbox", { name: "Card name" });
}

/** Types, picks the card name, and waits for its printings. */
async function search(box: HTMLInputElement, text: string) {
  fireEvent.change(box, { target: { value: text } });
  fireEvent.click(await screen.findByRole("button", { name: "Pick a printing of Sol Ring" }, { timeout: 2000 }));
  await screen.findByRole("button", { name: /^Add Sol Ring/ });
}

test("empties the box after an add but keeps the printings up", async () => {
  const onAdd = jest.fn();
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));

  expect(onAdd).toHaveBeenCalledWith("sol-ring");
  await waitFor(() => expect(box.value).toBe(""));
  // + again adds another copy.
  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  expect(onAdd).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Added 2 cards")).toBeTruthy();
});

test("All names goes back to the last search after an add", async () => {
  const box = renderPanel(jest.fn());
  await search(box, "sol ring");
  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  await waitFor(() => expect(box.value).toBe(""));
  // Let the search delay pass: it must not wipe the last search.
  await new Promise((resolve) => setTimeout(resolve, 400));

  fireEvent.click(screen.getByRole("button", { name: "← All names" }));

  expect(screen.getByRole("button", { name: "Pick a printing of Sol Ring" })).toBeTruthy();
});

test("typing a new name after an add searches that name", async () => {
  const box = renderPanel(jest.fn());
  await search(box, "sol ring");
  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  await waitFor(() => expect(box.value).toBe(""));

  fireEvent.change(box, { target: { value: "sol" } });

  expect(screen.queryByRole("button", { name: /^Add Sol Ring/ })).toBeNull();
  expect(await screen.findByRole("button", { name: "Pick a printing of Sol Ring" }, { timeout: 2000 })).toBeTruthy();
});
