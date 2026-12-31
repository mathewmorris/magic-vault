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

const STACKS_FLAG = "NEXT_PUBLIC_FEATURE_DECK_STACKS";

const original = process.env[FLAG];
const originalStacks = process.env[STACKS_FLAG];
beforeEach(() => {
  window.localStorage.clear();
  process.env[STACKS_FLAG] = "off";
});
afterEach(() => {
  if (original === undefined) delete process.env[FLAG];
  else process.env[FLAG] = original;
  if (originalStacks === undefined) delete process.env[STACKS_FLAG];
  else process.env[STACKS_FLAG] = originalStacks;
});

describe("with whole cards on", () => {
  beforeEach(() => {
    process.env[FLAG] = "on";
  });

  // On a phone the price sits beside the owned pill. A price that got wider with
  // the second copy went to its own line and pushed the cards below down.
  test.each(["cards", "art"])("a second copy doesn't make the price wider in the %s view", (view) => {
    window.localStorage.setItem("deck:view:cards", JSON.stringify(view));
    const priceSeen = (count: number) => {
      const entry = [{ card: card({}), count, board: "main" }] as unknown as DeckCardEntry[];
      const { unmount } = render(<DeckCardList cards={entry} format="standard" ownership={new Map()} onIncrement={jest.fn()} onDecrement={jest.fn()} onMove={jest.fn()} />);
      const price = screen.getByLabelText("Lightning Bolt (Main deck) price").cloneNode(true) as HTMLElement;
      unmount();
      const spoken = price.textContent;
      price.querySelectorAll(".sr-only").forEach((el) => el.remove());
      return { seen: price.textContent, spoken };
    };
    expect(priceSeen(2).seen).toBe(priceSeen(1).seen);
    expect(priceSeen(2).spoken).toBe("$1.50 each");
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
  test("the List view shows 2x, the type under the name, and edits from a small menu", () => {
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
    render(<DeckCardList cards={cards} format="standard" ownership={new Map()} {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    // Grouped by type, the group says the type; ungrouped, each row does.
    fireEvent.click(screen.getByRole("button", { name: "Group by type" }));
    const row = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    expect(row.textContent).toMatch(/^2xLightning Bolt/);
    expect(within(row).getByText("Instant")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^Add one/ })).toBeNull();

    fireEvent.click(within(row).getByRole("button", { name: "Edit Lightning Bolt (Main deck)" }));
    fireEvent.click(within(row).getByRole("button", { name: "Add one Lightning Bolt (Main deck)" }));
    expect(handlers.onIncrement).toHaveBeenCalledWith("bolt", "main");
    fireEvent.click(within(row).getByRole("button", { name: "Move to Sideboard" }));
    expect(handlers.onMove).toHaveBeenCalledWith("bolt", "main", "side");
    expect(within(row).queryByRole("button", { name: "Move to Sideboard" })).toBeNull();
  });

  test("the List view flags only a shortfall", () => {
    const ownership = new Map([
      ["bolt", { owned: 1 }],
      ["delver", { owned: 3 }],
    ]) as unknown as Parameters<typeof DeckCardList>[0]["ownership"];
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
    render(<DeckCardList cards={cards} format="standard" ownership={ownership} {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    expect(within(bolt).getByText("need 1")).toBeTruthy();
    const delverRow = screen.getAllByRole("link", { name: /^Delver of Secrets/ })[0]!.closest("li")!;
    expect(delverRow.textContent).not.toMatch(/need|own/);
  });

  test("with the Manage drawer on, the owned pill opens it instead of adding (issue 206)", () => {
    const ownership = new Map([
      ["bolt", { owned: 1 }],
      ["delver", { owned: 3 }],
    ]) as unknown as Parameters<typeof DeckCardList>[0]["ownership"];
    const onManage = jest.fn();
    const onAddMissing = jest.fn();
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn(), onAddMissing, onManage };
    render(<DeckCardList cards={cards} format="standard" ownership={ownership} {...handlers} />);

    // Cards view: the short card's pill opens the drawer.
    fireEvent.click(screen.getByRole("button", { name: "Manage Lightning Bolt" }));
    expect(onManage).toHaveBeenCalledWith({
      cardId: "bolt",
      name: "Lightning Bolt",
      board: "main",
      missing: { finish: "nonfoil", quantity: 1 },
    });

    // List view: the "need 1" pill does too, and nothing gets added.
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    fireEvent.click(within(bolt).getByRole("button", { name: "Manage Lightning Bolt" }));
    expect(onManage).toHaveBeenCalledTimes(2);
    expect(onAddMissing).not.toHaveBeenCalled();
  });

  test("+1 adds another copy of a card you already own enough of (issue 198)", () => {
    const ownership = new Map([
      ["bolt", { owned: 2 }],
      ["delver", { owned: 0 }],
    ]) as unknown as Parameters<typeof DeckCardList>[0]["ownership"];
    const onAddCopy = jest.fn();
    const handlers = {
      onIncrement: jest.fn(),
      onDecrement: jest.fn(),
      onMove: jest.fn(),
      onAddMissing: jest.fn(),
      onAddCopy,
      addMissingTo: "Deck staples",
    };
    render(<DeckCardList cards={cards} format="standard" ownership={ownership} {...handlers} />);

    // Cards view: the owned card gets a +1, the short one keeps its add button instead.
    fireEvent.click(screen.getByRole("button", { name: "Add another Lightning Bolt to Deck staples" }));
    expect(onAddCopy).toHaveBeenCalledWith({ cardId: "bolt", name: "Lightning Bolt", finish: "nonfoil", quantity: 1 });
    expect(screen.queryByRole("button", { name: /^Add another Delver/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Add 1 Delver of Secrets/ })).toBeTruthy();

    // List view: same +1 on the row.
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    fireEvent.click(within(bolt).getByRole("button", { name: "Add another Lightning Bolt to Deck staples" }));
    expect(onAddCopy).toHaveBeenCalledTimes(2);
  });

  test("no +1 without the handler", () => {
    const ownership = new Map([
      ["bolt", { owned: 2 }],
      ["delver", { owned: 1 }],
    ]) as unknown as Parameters<typeof DeckCardList>[0]["ownership"];
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
    render(<DeckCardList cards={cards} format="standard" ownership={ownership} {...handlers} />);
    expect(screen.queryByRole("button", { name: /^Add another/ })).toBeNull();
  });

  test("the List view keeps the commander as a whole card and a row", () => {
    const commanderDeck = [
      { card: card({ id: "atraxa", name: "Atraxa, Praetors' Voice", type_line: "Legendary Creature" }), count: 1, board: "commander" },
      ...cards,
    ] as unknown as DeckCardEntry[];
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
    render(<DeckCardList cards={commanderDeck} format="commander" ownership={new Map()} {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    // Above the list on a phone, in the preview column on a wide screen.
    expect(screen.getAllByRole("img", { name: "Atraxa, Praetors' Voice" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Atraxa, Praetors' Voice" }).length).toBeGreaterThan(1);
    expect(screen.queryByRole("img", { name: "Lightning Bolt" })).toBeNull();
  });
});

describe("foil marks", () => {
  const FOIL_FLAG = "NEXT_PUBLIC_FEATURE_DECK_FOIL";
  const originalFoil = process.env[FOIL_FLAG];
  beforeEach(() => {
    process.env[FLAG] = "on";
    process.env[FOIL_FLAG] = "on";
  });
  afterEach(() => {
    if (originalFoil === undefined) delete process.env[FOIL_FLAG];
    else process.env[FOIL_FLAG] = originalFoil;
  });

  const foilDeck = [
    { card: card({ finishes: ["nonfoil", "foil"] }), count: 2, board: "main", finish: "foil" },
    { card: delver, count: 1, board: "main", finish: "nonfoil" },
  ] as unknown as DeckCardEntry[];

  function renderFoilList(onSetFinish?: ReturnType<typeof jest.fn>) {
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn(), onSetFinish };
    render(<DeckCardList cards={foilDeck} format="standard" ownership={new Map()} {...handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
  }

  test("the List view marks a foil copy and leaves a plain one alone", () => {
    renderFoilList();
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    expect(within(bolt).getByLabelText("Lightning Bolt (Main deck) is foil")).toBeTruthy();
    const delverRow = screen.getAllByRole("link", { name: /^Delver of Secrets/ })[0]!.closest("li")!;
    expect(within(delverRow).queryByLabelText(/is foil|is etched/)).toBeNull();
  });

  test("the row menu sets the finish, offering only what the card is printed in", () => {
    const onSetFinish = jest.fn();
    renderFoilList(onSetFinish);
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    fireEvent.click(within(bolt).getByRole("button", { name: "Edit Lightning Bolt (Main deck)" }));
    const picker = within(bolt).getByRole("group", { name: "Lightning Bolt (Main deck) finish" });
    expect(within(picker).getByRole("button", { name: "Foil" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(picker).queryByRole("button", { name: "Etched" })).toBeNull();

    fireEvent.click(within(picker).getByRole("button", { name: "Not foil" }));
    expect(onSetFinish).toHaveBeenCalledWith("bolt", "main", "nonfoil");
  });

  test("no mark and no finish buttons with the flag off", () => {
    process.env[FOIL_FLAG] = "off";
    renderFoilList(undefined);
    const bolt = screen.getByRole("link", { name: "Lightning Bolt" }).closest("li")!;
    expect(within(bolt).queryByLabelText(/is foil/)).toBeNull();
    fireEvent.click(within(bolt).getByRole("button", { name: "Edit Lightning Bolt (Main deck)" }));
    expect(within(bolt).queryByRole("group", { name: /finish/ })).toBeNull();
  });
});

describe("with the Stacked view on", () => {
  beforeEach(() => {
    process.env[FLAG] = "on";
    process.env[STACKS_FLAG] = "on";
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

  test("the card size control changes how big the cards are", () => {
    renderList();
    const grid = () => screen.getByRole("link", { name: "Lightning Bolt" }).closest("ul")!.className;
    expect(grid()).toContain("sm:grid-cols-3");

    fireEvent.click(screen.getByRole("button", { name: "Large cards" }));

    expect(grid()).toContain("lg:grid-cols-3");
    expect(screen.getByRole("button", { name: "Large cards" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("shows only the cards you still need", () => {
    const entry = (id: string, needed: number, owned: number) => ({
      key: id,
      name: id,
      cardIds: [id],
      needed,
      owned,
      missing: Math.max(needed - owned, 0),
    });
    const ownership = new Map([
      ["bolt", entry("bolt", 2, 2)],
      ["delver", entry("delver", 1, 0)],
    ]);
    const handlers = { onIncrement: jest.fn(), onDecrement: jest.fn(), onMove: jest.fn() };
    render(<DeckCardList cards={cards} format="standard" ownership={ownership} {...handlers} />);

    fireEvent.change(screen.getByRole("combobox", { name: /^Show/ }), { target: { value: "need" } });

    expect(screen.queryByRole("link", { name: "Lightning Bolt" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Delver of Secrets/ }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Show all cards" }));
    expect(screen.getByRole("link", { name: "Lightning Bolt" })).toBeTruthy();
  });

  test("shows only one card type, and Show all cards brings the rest back", () => {
    renderList();
    const type = screen.getByRole("combobox", { name: "Card type" });
    // Only the types this deck has.
    expect(within(type).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "All types",
      "Creatures",
      "Instants",
    ]);

    fireEvent.change(type, { target: { value: "creatures" } });

    expect(screen.queryByRole("link", { name: "Lightning Bolt" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Delver of Secrets/ }).length).toBeGreaterThan(0);
    expect(screen.getByText(/Showing 1 of 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all cards" }));
    expect(screen.getByRole("link", { name: "Lightning Bolt" })).toBeTruthy();
  });

  test("jumps to a card type", () => {
    const scrolled: string[] = [];
    // jsdom has no scrollIntoView; stand one in that notes where it went.
    const before = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: function (this: Element) {
        scrolled.push(this.id);
      },
    });
    const raf = jest.spyOn(window, "requestAnimationFrame").mockImplementation((done) => {
      done(0);
      return 0;
    });
    renderList();

    fireEvent.change(screen.getByRole("combobox", { name: "Jump to a card type" }), {
      target: { value: "deck-main-instants" },
    });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Card types" })).getByRole("button", { name: /Creatures/ }));

    expect(scrolled).toEqual(["deck-main-instants", "deck-main-creatures"]);
    expect(document.getElementById("deck-main-instants")).toBeTruthy();
    raf.mockRestore();
    if (before) Object.defineProperty(Element.prototype, "scrollIntoView", before);
    else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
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
});

describe("with whole cards on and the Stacked view off", () => {
  beforeEach(() => {
    process.env[FLAG] = "on";
  });

  test("has no Stacked view and no folding boards", () => {
    renderList();
    const views = screen.getByRole("group", { name: "View" });
    expect(within(views).queryByRole("button", { name: "Stacked" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Main/ })).toBeNull();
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
