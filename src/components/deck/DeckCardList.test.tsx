/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { createEvent, fireEvent, render, screen, within } from "@testing-library/react";

import DeckCardList, { type DeckCardEntry } from "./DeckCardList";

const FLAG = "NEXT_PUBLIC_FEATURE_DECK_CARD_IMAGES";

const card = (overrides: Record<string, unknown>) => ({
  id: "bolt",
  name: "Lightning Bolt",
  image_uris: {
    small: "https://cards.scryfall.io/small/bolt.jpg",
    normal: "https://cards.scryfall.io/normal/bolt.jpg",
    art_crop: "https://cards.scryfall.io/art_crop/bolt.jpg",
  },
  card_faces: null,
  mana_cost: "{R}",
  cmc: 1,
  type_line: "Instant",
  oracle_text: "Lightning Bolt deals 3 damage to any target.",
  color_identity: ["R"],
  finishes: ["nonfoil"],
  artist: "Christopher Moeller",
  rarity: "uncommon",
  set: "a25",
  price: { prices: { usd: "1.50" } },
  ...overrides,
});

const delver = card({
  id: "delver",
  name: "Delver of Secrets // Insectile Aberration",
  image_uris: null,
  card_faces: [
    {
      mana_cost: "{U}",
      type_line: "Creature — Human Wizard",
      image_uris: { normal: "https://cards.scryfall.io/normal/front/delver.jpg", art_crop: "a.jpg" },
    },
    { type_line: "Creature — Human Insect", image_uris: { normal: "https://cards.scryfall.io/normal/back/delver.jpg" } },
  ],
  mana_cost: null,
  type_line: null,
});

const cards = [
  { card: card({}), count: 2, board: "main" },
  { card: delver, count: 1, board: "main" },
] as unknown as DeckCardEntry[];

function renderList() {
  const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
  return render(<DeckCardList cards={cards} format="standard" ownership={new Map()} {...handlers} />);
}

/**
 * A pointer event with its pointerType, which jsdom's events leave out.
 * React builds onPointerEnter from pointerover, so "enter" fires that.
 */
function pointer(element: Element, type: "pointerDown" | "pointerEnter", pointerType: string) {
  const event = type === "pointerEnter" ? createEvent.pointerOver(element) : createEvent.pointerDown(element);
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(element, event);
}

const original = process.env[FLAG];
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  if (original === undefined) delete process.env[FLAG];
  else process.env[FLAG] = original;
});

describe("with whole cards on", () => {
  beforeEach(() => {
    process.env[FLAG] = "on";
  });

  test("starts on the Cards view with each card's whole face", () => {
    renderList();

    const views = screen.getByRole("group", { name: "View" });
    expect(within(views).getByRole("button", { name: "Cards" }).getAttribute("aria-pressed")).toBe("true");
    const bolt = screen.getByRole("img", { name: "Lightning Bolt" });
    expect(bolt.getAttribute("src")).toBe("https://cards.scryfall.io/normal/bolt.jpg");
    expect(screen.getByLabelText("Lightning Bolt (Main deck) count").textContent).toBe("2");
  });

  test("flips a double-faced card to its back and back again", () => {
    renderList();
    const name = "Delver of Secrets // Insectile Aberration";

    expect(screen.getByRole("img", { name: `${name} (front)` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Show the back of ${name} (Main deck)` }));
    expect(screen.getByRole("img", { name: `${name} (back)` }).getAttribute("src")).toBe(
      "https://cards.scryfall.io/normal/back/delver.jpg",
    );
    fireEvent.click(screen.getByRole("button", { name: `Show the front of ${name} (Main deck)` }));
    expect(screen.getByRole("img", { name: `${name} (front)` })).toBeTruthy();
  });

  test("remembers the picked view", () => {
    const first = renderList();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    first.unmount();

    renderList();
    expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("the list pops the card out on hover and puts it away when the pointer leaves", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const link = screen.getByRole("link", { name: "Lightning Bolt" });

    pointer(link, "pointerEnter", "mouse");
    const peek = screen.getByRole("tooltip", { name: "Lightning Bolt card" });
    expect(within(peek).getByRole("img", { name: "Lightning Bolt" })).toBeTruthy();

    fireEvent.pointerLeave(link);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  test("the list shows both faces of a double-faced card in the pop-out", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const name = "Delver of Secrets // Insectile Aberration";

    pointer(screen.getByRole("link", { name }), "pointerEnter", "mouse");
    const peek = screen.getByRole("tooltip");
    expect(within(peek).getByRole("img", { name: `${name} (front)` })).toBeTruthy();
    expect(within(peek).getByRole("img", { name: `${name} (back)` })).toBeTruthy();
  });

  test("on a phone, a tap on a name opens the card instead of leaving the deck", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const link = screen.getByRole("link", { name: "Lightning Bolt" });

    pointer(link, "pointerDown", "touch");
    const tap = createEvent.click(link);
    fireEvent(link, tap);

    expect(tap.defaultPrevented).toBe(true);
    const sheet = screen.getByRole("dialog", { name: "Lightning Bolt" });
    expect(within(sheet).getByRole("img", { name: "Lightning Bolt" })).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Open card page" }).getAttribute("href")).toBe("/card/bolt");

    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  test("the Stacked view stacks cards by type, with each card's count", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Stacked" }));

    const instants = screen.getByRole("list", { name: "Instants" });
    const bolt = within(instants).getByRole("link", { name: "Lightning Bolt" });
    expect(bolt.getAttribute("href")).toBe("/card/bolt");
    expect(within(instants).getByLabelText(/^Lightning Bolt .* count$/).textContent).toBe("x2");
    const creatures = screen.getByRole("list", { name: "Creatures" });
    expect(within(creatures).getByRole("img", { name: "Delver of Secrets // Insectile Aberration" })).toBeTruthy();
  });

  test("the Stacked view stacks by mana value when not grouped by type", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Stacked" }));
    fireEvent.click(screen.getByRole("button", { name: "Group by type" }));

    expect(within(screen.getByRole("list", { name: "1 mana" })).getAllByRole("listitem")).toHaveLength(2);
  });

  test("the Stacked view pops the whole card out on hover", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Stacked" }));
    pointer(screen.getByRole("link", { name: "Lightning Bolt" }), "pointerEnter", "mouse");
    expect(screen.getByRole("tooltip")).toBeTruthy();
  });

  test("a board folds shut from its heading", () => {
    renderList();
    const toggle = screen.getByRole("button", { name: /^Main/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)!.className).toBe("hidden");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  test("the List view puts the type line under the name", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const row = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    expect(within(row).getByText("Instant")).toBeTruthy();
    expect(within(row).getByRole("button", { name: /^Add one Lightning Bolt/ })).toBeTruthy();
  });
});

describe("with whole cards off", () => {
  beforeEach(() => {
    process.env[FLAG] = "off";
  });

  test("keeps the Art and List views only, with no pop-out", () => {
    renderList();

    const views = screen.getByRole("group", { name: "View" });
    expect(within(views).queryByRole("button", { name: "Cards" })).toBeNull();
    expect(within(views).getByRole("button", { name: "Art" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "List" }));
    pointer(screen.getByRole("link", { name: "Lightning Bolt" }), "pointerEnter", "mouse");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
