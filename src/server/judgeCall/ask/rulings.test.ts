import { askRulings } from "./rulings";
import type { AskCardRow } from "./findCards";

jest.mock("~/server/rulings/cardRulings", () => ({
  rulingOracleIds: jest.fn(() => ["o-1"]),
  rulingsFromDb: jest.fn(),
}));

import { rulingsFromDb } from "~/server/rulings/cardRulings";

const fromDb = rulingsFromDb as jest.Mock;
const card = { id: "cd212de7-25f6-4b3b-a35b-df7d87fe205b", oracle_id: "o-1", card_faces: null } as AskCardRow;
const ruling = { source: "wotc", published_at: "2024-01-01", comment: "Yes." };
const env = { ...process.env };

afterEach(() => {
  process.env = { ...env };
});

test("uses the synced rulings when there are any", async () => {
  fromDb.mockResolvedValue([ruling]);
  const fallback = jest.fn();
  expect(await askRulings({} as never, card, { fallback })).toEqual([ruling]);
  expect(fallback).not.toHaveBeenCalled();
});

test("asks Scryfall before the first sync", async () => {
  process.env.SCRYFALL_FALLBACK = "on";
  fromDb.mockResolvedValue(null);
  const fallback = jest.fn(() => Promise.resolve({ status: "ok" as const, rulings: [ruling] }));
  expect(await askRulings({} as never, card, { fallback })).toEqual([ruling]);
  expect(fallback).toHaveBeenCalledWith(card.id);
});

test("null when Scryfall can't say either", async () => {
  process.env.SCRYFALL_FALLBACK = "on";
  fromDb.mockResolvedValue(null);
  const fallback = jest.fn(() => Promise.reject(new Error("offline")));
  expect(await askRulings({} as never, card, { fallback })).toBeNull();
});
