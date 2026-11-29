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
jest.mock("~/utils/api", () => ({
  api: {
    card: {
      owned: { useQuery: () => ({ data: owned, isLoading: owned === undefined, isError: false }) },
    },
  },
}));

jest.mock("~/components/AddToPicker", () => ({
  __esModule: true,
  default: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

beforeEach(() => {
  status = "authenticated";
  owned = undefined;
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
