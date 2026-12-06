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
    image_uris: null,
    card_faces: null,
  },
];

jest.mock("~/utils/api", () => ({
  api: {
    card: {
      search: {
        useQuery: (input: { name: string }) => ({
          data: { items: input.name.length >= 2 ? cards : [] },
          isError: false,
          isFetching: false,
        }),
      },
    },
  },
}));

jest.mock("next/image", () => ({
  __esModule: true,
  default: () => null,
}));

function renderPanel(onAdd: jest.Mock) {
  render(
    <DeckAddPanel
      format="commander"
      boards={["main"]}
      inDeck={new Map()}
      onAdd={onAdd}
      onUndo={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  return screen.getByRole<HTMLInputElement>("searchbox", { name: "Card name" });
}

async function search(box: HTMLInputElement, text: string) {
  fireEvent.change(box, { target: { value: text } });
  await screen.findByRole("button", { name: /^Add Sol Ring/ }, { timeout: 2000 });
}

test("clears the box after a card is added and keeps focus there", async () => {
  const onAdd = jest.fn(() => Promise.resolve());
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  });

  expect(onAdd).toHaveBeenCalledWith("sol-ring", "main");
  await waitFor(() => expect(box.value).toBe(""));
  expect(document.activeElement).toBe(box);
  expect(screen.getByText(/Just added/)).toBeTruthy();
});

test("keeps the search when the add fails", async () => {
  const onAdd = jest.fn(() => Promise.reject(new Error("nope")));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  });

  expect(box.value).toBe("sol ring");
  expect(screen.queryByText(/Just added/)).toBeNull();
});

test("leaves new typing alone if the add lands after it", async () => {
  let finish: () => void = () => undefined;
  const onAdd = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const box = renderPanel(onAdd);
  await search(box, "sol ring");

  fireEvent.click(screen.getByRole("button", { name: /^Add Sol Ring/ }));
  fireEvent.change(box, { target: { value: "arcane" } });
  await act(async () => finish());

  expect(box.value).toBe("arcane");
});
