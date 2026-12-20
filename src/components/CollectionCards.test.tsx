/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";

import CollectionCards, { type CollectionCard } from "./CollectionCards";

jest.mock("next/image", () => ({
  __esModule: true,
  default: () => null,
}));

function entry(overrides: Partial<CollectionCard> & { finishes?: string[] } = {}): CollectionCard {
  const { finishes = ["nonfoil", "foil"], ...rest } = overrides;
  return {
    card: {
      id: "norn",
      name: "Elesh Norn",
      finishes,
      image: null,
      art: null,
      prices: null,
      manaCost: null,
      typeLine: null,
      colors: [],
      set: "one",
      setName: "Phyrexia: All Will Be One",
      collectorNumber: "12",
      rarity: "mythic",
      artist: null,
    },
    finish: "nonfoil",
    condition: "NM",
    language: "en",
    count: 1,
    addedAt: new Date("2026-12-01T00:00:00.000Z"),
    buyLinks: [],
    ...rest,
  } as CollectionCard;
}

const handlers = () => ({
  onIncrement: jest.fn(),
  onDecrement: jest.fn(),
  onRemove: jest.fn(),
  onChangeFinish: jest.fn(),
  onAddFinish: jest.fn(),
  onSplitOne: jest.fn(),
});

describe("foil and non-foil side by side (issue 182)", () => {
  test("a non-foil card that comes in foil offers + Foil, which adds a foil copy", () => {
    const on = handlers();
    render(<CollectionCards cards={[entry()]} {...on} />);

    fireEvent.click(screen.getByRole("button", { name: "Add a foil copy of Elesh Norn" }));
    expect(on.onAddFinish).toHaveBeenCalledWith("norn", "foil");
    // One copy: nothing to split.
    expect(screen.queryByRole("button", { name: /^Make one/ })).toBeNull();
  });

  test("two copies offer Make 1 foil, which moves one copy", () => {
    const on = handlers();
    render(<CollectionCards cards={[entry({ count: 2 })]} {...on} />);

    fireEvent.click(screen.getByRole("button", { name: "Make one Elesh Norn (Non-foil) foil" }));
    expect(on.onSplitOne).toHaveBeenCalledWith("norn", "nonfoil", "foil");
  });

  test("with both finishes in the list, each keeps its own count and no + shows", () => {
    render(
      <CollectionCards cards={[entry(), entry({ finish: "foil" })]} {...handlers()} />,
    );

    expect(screen.getByLabelText("Elesh Norn (Non-foil) count").textContent).toBe("1");
    expect(screen.getByLabelText("Elesh Norn (Foil) count").textContent).toBe("1");
    expect(screen.queryByRole("button", { name: /^Add a .* copy of/ })).toBeNull();
  });

  test("a card that only comes in non-foil offers nothing", () => {
    render(<CollectionCards cards={[entry({ finishes: ["nonfoil"], count: 3 })]} {...handlers()} />);

    expect(screen.queryByRole("button", { name: /^Add a .* copy of/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Make one/ })).toBeNull();
  });

  test("without the handlers (flag off) there are no new buttons", () => {
    render(
      <CollectionCards
        cards={[entry({ count: 2 })]}
        onIncrement={jest.fn()}
        onDecrement={jest.fn()}
        onRemove={jest.fn()}
        onChangeFinish={jest.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /^Add a .* copy of/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Make one/ })).toBeNull();
  });
});
