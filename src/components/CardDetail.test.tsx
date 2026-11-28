/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";

import { buildCard } from "~/server/testing/cardFixture";

import CardDetail, { RULINGS_SHOWN, type CardDetailData, type CardRuling } from "./CardDetail";

type QueryState = { data?: CardRuling[]; isError?: boolean };
let query: QueryState = {};
const useQuery = jest.fn();
const refetch = jest.fn();
jest.mock("~/utils/api", () => ({
  api: {
    card: {
      rulings: {
        useQuery: (input: unknown, options: unknown) => {
          useQuery(input, options);
          return { ...query, refetch };
        },
      },
    },
  },
}));

const card: CardDetailData = {
  ...buildCard({ id: "88d50518-5cfc-45de-a125-acabf97b8743", name: "Hive Mind", oracle_text: "Copies spells." }),
  printings: [],
  hasMorePrintings: false,
  buyLinks: [],
};

const ruling = (n: number, source = "wotc"): CardRuling => ({
  source,
  published_at: "2009-10-01",
  comment: `Ruling number ${n}.`,
});

function rulingsSection() {
  return screen.getByRole("region", { name: /Rulings/ });
}

beforeEach(() => {
  query = {};
});

test("shows the server's rulings open, with date and source, without fetching", () => {
  render(<CardDetail card={card} rulings={[ruling(1), ruling(2, "scryfall")]} />);

  const section = rulingsSection();
  expect(within(section).getByText("Ruling number 1.")).toBeTruthy();
  expect(within(section).getByText("Oct 1, 2009 · Wizards of the Coast")).toBeTruthy();
  expect(within(section).getByText("Oct 1, 2009 · Scryfall note")).toBeTruthy();
  expect(useQuery).toHaveBeenCalledWith(
    { id: card.id },
    expect.objectContaining({ enabled: false }),
  );
});

test("long lists show the first few, then all of them on request", () => {
  const many = Array.from({ length: RULINGS_SHOWN + 3 }, (_, i) => ruling(i + 1));
  render(<CardDetail card={card} rulings={many} />);

  const section = rulingsSection();
  expect(within(section).getAllByRole("listitem")).toHaveLength(RULINGS_SHOWN);
  fireEvent.click(within(section).getByRole("button", { name: `Show all ${many.length} rulings` }));
  expect(within(section).getAllByRole("listitem")).toHaveLength(many.length);
  fireEvent.click(within(section).getByRole("button", { name: "Show fewer rulings" }));
  expect(within(section).getAllByRole("listitem")).toHaveLength(RULINGS_SHOWN);
});

test("says so when a card has no rulings", () => {
  render(<CardDetail card={card} rulings={[]} />);
  expect(within(rulingsSection()).getByText("No rulings for this card.")).toBeTruthy();
});

test("without server rulings it fetches them, showing loading first", () => {
  render(<CardDetail card={card} />);
  expect(within(rulingsSection()).getByText("Loading rulings...")).toBeTruthy();
  expect(useQuery).toHaveBeenCalledWith({ id: card.id }, expect.objectContaining({ enabled: true }));
});

test("fetched rulings show once they arrive", () => {
  query = { data: [ruling(7)] };
  render(<CardDetail card={card} rulings={null} />);
  expect(within(rulingsSection()).getByText("Ruling number 7.")).toBeTruthy();
});

test("a failed fetch says so and can be retried", () => {
  query = { isError: true };
  render(<CardDetail card={card} />);
  const section = rulingsSection();
  expect(within(section).getByText("Couldn't load rulings right now.")).toBeTruthy();
  fireEvent.click(within(section).getByRole("button", { name: "Try again" }));
  expect(refetch).toHaveBeenCalled();
});

test("shows the share buttons with the card's address when given one", () => {
  const shareUrl = `https://magic-vault.example/card/${card.id}`;
  render(<CardDetail card={card} rulings={[]} shareUrl={shareUrl} />);

  const share = screen.getByRole("region", { name: "Share this card" });
  expect(within(share).getByRole("button", { name: /Copy link/ })).toBeTruthy();
  const x = within(share).getByRole("link", { name: /^X/ });
  expect(x.getAttribute("href")).toContain(encodeURIComponent(shareUrl));
  expect(x.getAttribute("href")).toContain(encodeURIComponent("Hive Mind on Magic Vault"));
});

test("no share buttons without an address", () => {
  render(<CardDetail card={card} rulings={[]} />);
  expect(screen.queryByRole("region", { name: "Share this card" })).toBeNull();
});
