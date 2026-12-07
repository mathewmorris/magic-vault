/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { type DeckProblem } from "~/utils/deck/checkDeck";
import { type DeckOwnership } from "~/utils/deck/ownership";
import DeckStats, { type DeckStatsCard } from "./DeckStats";

const bolt: DeckStatsCard = {
  card: {
    id: "bolt",
    name: "Lightning Bolt",
    mana_cost: "{R}",
    cmc: 1,
    type_line: "Instant",
    oracle_text: "Lightning Bolt deals 3 damage to any target.",
    color_identity: ["R"],
    finishes: ["nonfoil", "foil"],
    price: { prices: { usd: "2.00" } },
  },
  count: 4,
  board: "main",
};

const mountain: DeckStatsCard = {
  card: {
    id: "mountain",
    name: "Mountain",
    mana_cost: "",
    cmc: 0,
    type_line: "Basic Land — Mountain",
    oracle_text: "({T}: Add {R}.)",
    color_identity: ["R"],
    finishes: ["nonfoil"],
    price: { prices: { usd: "0.25" } },
  },
  count: 16,
  board: "main",
};

const shock: DeckStatsCard = {
  card: { ...bolt.card, id: "shock", name: "Shock", price: { prices: { usd: "0.10" } } },
  count: 2,
  board: "side",
};

const cards = [bolt, mountain, shock];

const ownership: DeckOwnership = {
  cards: [
    { key: "oracle:bolt", name: "Lightning Bolt", cardIds: ["bolt"], needed: 4, owned: 1, missing: 3, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
    { key: "oracle:mountain", name: "Mountain", cardIds: ["mountain"], needed: 16, owned: 16, missing: 0, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
    { key: "oracle:shock", name: "Shock", cardIds: ["shock"], needed: 2, owned: 2, missing: 0, proxies: 0, otherDecks: [], inBuiltDecks: 0 },
  ],
  totals: { needed: 22, owned: 19, missing: 3, proxies: 0, inOtherDecks: 0 },
};

const tooSmall: DeckProblem = {
  kind: "deck_too_small",
  count: 20,
  min: 60,
  message: "Main deck has 20 cards, Modern needs at least 60",
};

function statValue(label: string) {
  const term = screen.getByText(label, { selector: "dt" });
  return term.parentElement?.textContent ?? "";
}

describe("DeckStats", () => {
  test("shows value, card count with the sideboard apart, average mana value and lands", () => {
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={ownership} />);

    const region = screen.getByRole("region", { name: "Deck stats" });
    expect(region).toBeTruthy();
    expect(statValue("Value")).toContain("$12.00");
    expect(statValue("Value")).toContain("Priciest: Lightning Bolt ($2.00)");
    expect(statValue("Cards")).toContain("20");
    expect(statValue("Cards")).toContain("+2 in sideboard");
    expect(statValue("Avg mana value")).toContain("1.00");
    expect(statValue("Lands")).toContain("16");
    expect(statValue("Lands")).toContain("80% of the deck");
  });

  test("describes the mana curve for screen readers", () => {
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={ownership} />);

    expect(screen.getByRole("img", { name: "Mana curve. 1 mana: 4" })).toBeTruthy();
  });

  test("says the deck is legal when there are no problems", () => {
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={ownership} />);

    expect(screen.getByText("Legal in Modern")).toBeTruthy();
  });

  test("lists problems under the deck-problems anchor", () => {
    const { container } = render(<DeckStats cards={cards} format="modern" problems={[tooSmall]} ownership={ownership} />);

    const block = container.querySelector("#deck-problems");
    expect(block?.textContent).toContain("Not legal in Modern yet: 1 thing to fix");
    expect(block?.textContent).toContain(tooSmall.message);
    expect(screen.queryByText("Legal in Modern")).toBeNull();
  });

  test("shows what you own, what's missing and what it costs", () => {
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={ownership} />);

    expect(screen.getByText(/You own/).textContent).toBe("You own 19 of 22");
    expect(screen.getByRole("progressbar", { name: "Cards you own" }).getAttribute("aria-valuenow")).toBe("19");
    expect(screen.getByText("About $6.00 to finish it")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Missing cards" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toStrictEqual(["3 Lightning Bolt"]);
  });

  test("copies the missing list", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={ownership} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy missing list" }));
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith("3 Lightning Bolt");
    expect(screen.getByRole("status").textContent).toContain("Copied");
  });

  test("says so when you own every card", () => {
    const allOwned: DeckOwnership = {
      cards: ownership.cards.map((card) => ({ ...card, owned: card.needed, missing: 0 })),
      totals: { needed: 22, owned: 22, missing: 0, proxies: 0, inOtherDecks: 0 },
    };

    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={allOwned} />);

    expect(screen.getByText(/You own every card in this deck/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy missing list" })).toBeNull();
  });

  test("shows a spinner while ownership loads", () => {
    render(<DeckStats cards={cards} format="modern" problems={[]} ownership={undefined} />);

    expect(screen.getByRole("status").textContent).toContain("Checking your collections");
  });

  test("offers a retry when ownership fails", () => {
    const onRetry = jest.fn();
    render(
      <DeckStats cards={cards} format="modern" problems={[]} ownership={undefined} ownershipError onRetryOwnership={onRetry} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByRole("alert").textContent).toContain("Couldn't check your collections.");
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  test("handles an empty deck", () => {
    const empty: DeckOwnership = { cards: [], totals: { needed: 0, owned: 0, missing: 0, proxies: 0, inOtherDecks: 0 } };

    render(<DeckStats cards={[]} format="commander" problems={[]} ownership={empty} />);

    expect(statValue("Value")).toContain("$0.00");
    expect(statValue("Avg mana value")).toContain("None");
    expect(screen.getByRole("img", { name: "Mana curve. No spells yet" })).toBeTruthy();
  });
});
