/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";

import DeckAddPanel from "./DeckAddPanel";

// The forgiving search (addSuggest flag) in the deck's Add cards panel.

const card = (id: string, name: string) => ({
  id,
  name,
  rarity: "common",
  set: "tst",
  set_name: "Test Set",
  collector_number: "1",
  released_at: "2021-04-23",
  image_uris: null,
  card_faces: null,
});

const page = <T,>(items: T[]) => ({
  data: { pages: [{ items, nextCursor: null }] },
  isError: false,
  isFetching: false,
  isLoading: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: jest.fn(),
});

const nameRow = (name: string, yours: boolean, legal: boolean | null) => ({
  key: name,
  name,
  printings: 1,
  set: null,
  number: null,
  card: card(name.toLowerCase().replace(/ /g, "-"), name),
  yours,
  legal,
});

const mockAsked: unknown[] = [];
const mockPicked: string[] = [];

jest.mock("~/utils/api", () => ({
  api: {
    card: {
      addNames: {
        useInfiniteQuery: (input: unknown) => {
          mockAsked.push(input);
          return page([
            nameRow("Llanowar Elite", true, true),
            nameRow("Llanowar Elves", false, true),
            nameRow("Llanowar Wastes", false, false),
          ]);
        },
      },
      printings: {
        useInfiniteQuery: (input: { name: string }) => {
          mockPicked.push(input.name);
          return page([card("p1", input.name)]);
        },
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

beforeEach(() => {
  process.env.NEXT_PUBLIC_FEATURE_ADD_SUGGEST = "on";
  mockAsked.length = 0;
  mockPicked.length = 0;
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_FEATURE_ADD_SUGGEST;
});

function renderPanel() {
  render(
    <DeckAddPanel
      format="commander"
      boards={["main"]}
      inDeck={new Map()}
      onAdd={jest.fn(() => Promise.resolve())}
      onUndo={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  return screen.getByRole<HTMLInputElement>("searchbox", { name: "Card name" });
}

test("asks for the forgiving search with the deck's format", async () => {
  const box = renderPanel();
  fireEvent.change(box, { target: { value: "llanowar elfs" } });
  await screen.findByRole("button", { name: "Pick a printing of Llanowar Elite" }, { timeout: 2000 });

  expect(mockAsked).toContainEqual({ q: "llanowar elfs", suggest: true, format: "commander" });
});

test("lists your cards first, then all cards, and says what isn't legal", async () => {
  const box = renderPanel();
  fireEvent.change(box, { target: { value: "llanowar" } });
  await screen.findByRole("button", { name: "Pick a printing of Llanowar Elite" }, { timeout: 2000 });

  expect(screen.getByText("Your cards")).toBeTruthy();
  expect(screen.getByText("All cards")).toBeTruthy();
  expect(screen.getByText(/Not legal in Commander/)).toBeTruthy();
});

test("arrow keys and Enter in the box pick a name", async () => {
  const box = renderPanel();
  fireEvent.change(box, { target: { value: "llanowar" } });
  await screen.findByRole("button", { name: "Pick a printing of Llanowar Elite" }, { timeout: 2000 });

  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(screen.getByRole("button", { name: "Pick a printing of Llanowar Elves" }).getAttribute("aria-current")).toBe("true");
  fireEvent.keyDown(box, { key: "Enter" });

  expect(await screen.findByRole("heading", { name: "Llanowar Elves" })).toBeTruthy();
  expect(mockPicked).toContain("Llanowar Elves");
});

test("Enter with nothing picked opens the first name", async () => {
  const box = renderPanel();
  fireEvent.change(box, { target: { value: "llanowar" } });
  await screen.findByRole("button", { name: "Pick a printing of Llanowar Elite" }, { timeout: 2000 });

  fireEvent.keyDown(box, { key: "Enter" });

  expect(await screen.findByRole("heading", { name: "Llanowar Elite" })).toBeTruthy();
});
