/**
 * @jest-environment jsdom
 */
import { render, screen, within } from "@testing-library/react";

import YourCopies from "./YourCopies";

let status = "authenticated";
jest.mock("next-auth/react", () => ({ useSession: () => ({ status, data: null }) }));

type Owned = {
  thisPrinting: number;
  anyPrinting: number;
  inCollections: { collectionId: string; name: string; count: number; thisPrinting: number }[];
  inDecks: { deckId: string; name: string; count: number; thisPrinting: number }[];
};
let owned: Record<string, Owned> | undefined;
type PrintingRow = {
  cardId: string;
  setName: string | null;
  setCode: string | null;
  collectorNumber: string | null;
  owned: number;
  inDecks: number;
  places: { kind: "collection" | "deck"; id: string; name: string; count: number; built?: boolean }[];
};
let byPrinting: PrintingRow[] | undefined;
jest.mock("~/utils/api", () => ({
  api: {
    card: {
      owned: { useQuery: () => ({ data: owned, isLoading: owned === undefined, isError: false }) },
      copiesByPrinting: {
        useQuery: () => ({ data: byPrinting, isLoading: byPrinting === undefined, isError: false }),
      },
    },
  },
}));

jest.mock("~/components/AddToPicker", () => ({
  __esModule: true,
  default: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

const FLAG = "NEXT_PUBLIC_FEATURE_CARD_COPIES_BY_PRINTING";

beforeEach(() => {
  status = "authenticated";
  owned = undefined;
  byPrinting = undefined;
  delete process.env[FLAG];
});

afterAll(() => {
  delete process.env[FLAG];
});

test("signed out, it links to sign in and back to this card", () => {
  status = "unauthenticated";
  render(<YourCopies cardId="bolt" cardName="Lightning Bolt" />);

  const link = screen.getByRole("link", { name: "Sign in to track your copies" });
  expect(link.getAttribute("href")).toBe(`/api/auth/signin?callbackUrl=${encodeURIComponent("/card/bolt")}`);
  expect(screen.queryByRole("region", { name: "Your copies" })).toBeNull();
});

test("says how many you have, where, and which decks it's in", () => {
  owned = {
    bolt: {
      thisPrinting: 2,
      anyPrinting: 3,
      inCollections: [
        { collectionId: "c1", name: "Trade binder", count: 2, thisPrinting: 2 },
        { collectionId: "c2", name: "Elves", count: 1, thisPrinting: 0 },
      ],
      inDecks: [{ deckId: "d1", name: "Burn", count: 4, thisPrinting: 4 }],
    },
  };
  render(<YourCopies cardId="bolt" cardName="Lightning Bolt" />);

  const panel = screen.getByRole("region", { name: "Your copies" });
  expect(panel.textContent).toContain("You have 3 (2 of this printing) across Trade binder (2), Elves");
  expect(within(panel).getByRole("link", { name: "Trade binder" }).getAttribute("href")).toBe("/collection/c1");
  expect(within(panel).getByRole("link", { name: "Burn" }).getAttribute("href")).toBe("/deck/d1");
  expect(within(panel).getByRole("button", { name: "Add to collection" })).toBeTruthy();
  expect(within(panel).getByRole("button", { name: "Add to deck" })).toBeTruthy();
});

test("says so when you have none", () => {
  owned = { bolt: { thisPrinting: 0, anyPrinting: 0, inCollections: [], inDecks: [] } };
  render(<YourCopies cardId="bolt" cardName="Lightning Bolt" />);
  expect(screen.getByText("None in your collections yet.")).toBeTruthy();
});

describe("printing by printing (issue 181)", () => {
  beforeEach(() => {
    process.env[FLAG] = "on";
  });

  test("counts only this printing and names the decks each printing is in", () => {
    byPrinting = [
      {
        cardId: "flats-zen",
        setName: "Zendikar",
        setCode: "zen",
        collectorNumber: "214",
        owned: 1,
        inDecks: 0,
        places: [{ kind: "collection", id: "c1", name: "Binder", count: 1 }],
      },
      {
        cardId: "flats-mh2",
        setName: "Modern Horizons 2",
        setCode: "mh2",
        collectorNumber: "248",
        owned: 1,
        inDecks: 1,
        places: [
          { kind: "collection", id: "c1", name: "Binder", count: 1 },
          { kind: "deck", id: "d1", name: "Turtle", count: 1, built: true },
        ],
      },
    ];
    render(<YourCopies cardId="flats-zen" cardName="Marsh Flats" />);

    const panel = screen.getByRole("region", { name: "Your copies" });
    expect(panel.textContent).toContain("You have 1 of this printing · 1 in other printings");

    const rows = within(panel).getAllByRole("listitem");
    expect(rows[0]?.textContent).toContain("This printing (Zendikar #214) · Own 1");
    expect(rows[0]?.textContent).not.toContain("Turtle");
    expect(rows[1]?.textContent).toContain("Modern Horizons 2 #248 · Own 1 · 1 in a deck");
    expect(rows[1]?.textContent).toContain("Deck: Turtle (built)");
    expect(within(rows[1]!).getByRole("link", { name: "Modern Horizons 2 #248" }).getAttribute("href")).toBe(
      "/card/flats-mh2",
    );
    expect(within(rows[1]!).getByRole("link", { name: "Turtle (built)" }).getAttribute("href")).toBe("/deck/d1");
  });

  test("says when you have none of this printing", () => {
    byPrinting = [];
    render(<YourCopies cardId="flats-zen" cardName="Marsh Flats" />);
    expect(screen.getByRole("region", { name: "Your copies" }).textContent).toContain(
      "You have none of this printing",
    );
  });
});
