/**
 * @jest-environment jsdom
 */
import { describe, expect, test } from "@jest/globals";

import { type OwnershipEntry } from "~/utils/deck/ownership";

import { passesOwnFilter, rowCovered } from "./DeckCardList";

const row = (proxies = 0, board: "main" | "side" = "main") => ({ view: { id: "fow" }, board, proxies });
const entry = (missing: number) => ({ missing }) as OwnershipEntry;

describe("rowCovered", () => {
  test("without the drawer's count: proxies plus everything you own, up to the count", () => {
    expect(rowCovered(row(), 11, 11)).toBe(11);
    expect(rowCovered(row(1), 3, 4)).toBe(4);
    expect(rowCovered(row(), 2, 4)).toBe(2);
  });

  test("with it, a copy used by another board isn't counted again (Mat, Dec 31)", () => {
    // Own 11, but one sits in the sideboard: the main deck has 10 of 11.
    expect(rowCovered(row(), 11, 11, () => ({ covered: 10 }))).toBe(10);
    expect(rowCovered(row(), 11, 11, () => undefined)).toBe(11);
  });

  test("never more than the count, never below 0", () => {
    expect(rowCovered(row(), 0, 2, () => ({ covered: 5 }))).toBe(2);
    expect(rowCovered(row(), 0, 2, () => ({ covered: -1 }))).toBe(0);
  });
});

describe("passesOwnFilter", () => {
  test("uses the row's own shortfall when there is one", () => {
    expect(passesOwnFilter(entry(0), "need", 1)).toBe(true);
    expect(passesOwnFilter(entry(0), "have", 1)).toBe(false);
    expect(passesOwnFilter(entry(2), "have", 0)).toBe(true);
  });

  test("falls back to the card's shortfall", () => {
    expect(passesOwnFilter(entry(1), "need")).toBe(true);
    expect(passesOwnFilter(undefined, "need", 1)).toBe(false);
    expect(passesOwnFilter(undefined, "all")).toBe(true);
  });
});
