/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";

import { artCredit, DeckTile, type DeckTileSummary } from "./DeckTile";

const deck = { id: "d1", name: "Atraxa Superfriends", format: "commander", cardCount: 100 };

const summary = (overrides: Partial<DeckTileSummary> = {}): DeckTileSummary => ({
  cardCount: 100,
  totalCents: 45678,
  colors: ["W", "U", "B", "G"],
  cover: { art: "https://cards.scryfall.io/art_crop/atraxa.jpg", name: "Atraxa, Praetors' Voice", artist: "Victor Adame Minguez" },
  problemCount: 0,
  owned: 54,
  needed: 100,
  ...overrides,
});

describe("DeckTile", () => {
  test("shows the deck's name, format, count, value, colors, legality and ownership", () => {
    render(<DeckTile deck={deck} summary={summary()} />);

    expect(screen.getByRole("link").getAttribute("href")).toBe("/deck/d1");
    expect(screen.getByText("Atraxa Superfriends")).toBeTruthy();
    expect(screen.getByText("Commander")).toBeTruthy();
    expect(screen.getByText("100 cards")).toBeTruthy();
    expect(screen.getByText("$456.78")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Colors: White, Blue, Black, Green" })).toBeTruthy();
    expect(screen.getByText("Legal")).toBeTruthy();
    expect(screen.getByText("Own 54 of 100")).toBeTruthy();
    expect(screen.getByText(artCredit(summary().cover!))).toBeTruthy();
  });

  test("counts problems when the deck isn't legal", () => {
    render(<DeckTile deck={deck} summary={summary({ problemCount: 3 })} />);

    expect(screen.getByText("3 problems")).toBeTruthy();
  });

  test("an empty deck asks for cards instead of showing legality", () => {
    render(<DeckTile deck={{ ...deck, cardCount: 0 }} summary={summary({ cardCount: 0, cover: null, problemCount: 2 })} />);

    expect(screen.getByText("0 cards")).toBeTruthy();
    expect(screen.getByText("Empty. Time to add some cards.")).toBeTruthy();
    expect(screen.queryByText("2 problems")).toBeNull();
  });

  test("credits the artist next to the art", () => {
    expect(artCredit({ art: "x", name: "Sol Ring", artist: "Mike Bierek" })).toBe(
      "Sol Ring · Illus. Mike Bierek · © Wizards of the Coast",
    );
    expect(artCredit({ art: "x", name: "Sol Ring", artist: null })).toBe("Sol Ring · © Wizards of the Coast");
  });
});
