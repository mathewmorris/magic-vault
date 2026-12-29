import { describe, expect, test } from "@jest/globals";

import { planOverflow, planSync, proposePlacements, type FreeCopy, type PlacementDeck } from "./plan";

const row = (cardId: string, count: number, extra: Partial<{ collectionId: string; finish: string }> = {}) => ({
  collectionId: extra.collectionId ?? "binder",
  cardId,
  finish: extra.finish ?? "nonfoil",
  condition: "NM",
  language: "en",
  count,
});

const copy = (id: string, cardId: string, extra: Partial<{ deckId: string | null; at: number; finish: string }> = {}) => ({
  id,
  collectionId: "binder",
  cardId,
  finish: extra.finish ?? "nonfoil",
  deckId: extra.deckId ?? null,
  createdAt: new Date(extra.at ?? 0),
});

describe("planSync", () => {
  test("makes one copy per count when there are none yet", () => {
    const plan = planSync([row("bolt", 3), row("bolt", 1, { finish: "foil" })], []);
    expect(plan.create).toHaveLength(4);
    expect(plan.create.filter((c) => c.finish === "foil")).toHaveLength(1);
    expect(plan.retire).toEqual([]);
  });

  test("does nothing when copies already match the counts", () => {
    expect(planSync([row("bolt", 2)], [copy("a", "bolt"), copy("b", "bolt")])).toEqual({ create: [], retire: [] });
  });

  test("a lower count retires free copies first, newest first, so decks keep theirs", () => {
    const plan = planSync(
      [row("bolt", 1)],
      [copy("old-free", "bolt", { at: 1 }), copy("in-deck", "bolt", { at: 3, deckId: "elves" }), copy("new-free", "bolt", { at: 2 })],
    );
    expect(plan.retire.map((c) => c.id)).toEqual(["new-free", "old-free"]);
  });

  test("a card gone from the collection retires all its copies, placed ones last", () => {
    const plan = planSync([], [copy("in-deck", "bolt", { deckId: "elves" }), copy("free", "bolt")]);
    expect(plan.retire).toEqual([
      { id: "free", deckId: null },
      { id: "in-deck", deckId: "elves" },
    ]);
  });

  test("each finish and collection is counted on its own", () => {
    const plan = planSync([row("bolt", 1), row("bolt", 1, { collectionId: "box" })], [copy("a", "bolt", { finish: "foil" })]);
    expect(plan.create.map((c) => `${c.collectionId}:${c.finish}`).sort()).toEqual(["binder:nonfoil", "box:nonfoil"]);
    expect(plan.retire.map((c) => c.id)).toEqual(["a"]);
  });
});

const free = (id: string, cardId: string, oracleKey: string, finish = "nonfoil"): FreeCopy => ({ id, cardId, oracleKey, finish });

const deck = (deckId: string, entries: Partial<PlacementDeck["entries"][number]>[], extra: Partial<PlacementDeck> = {}): PlacementDeck => ({
  deckId,
  name: deckId,
  built: false,
  updatedAt: new Date(0),
  ...extra,
  entries: entries.map((entry) => ({
    cardId: "bolt-m10",
    oracleKey: "oracle:bolt",
    board: "main",
    count: 1,
    proxies: 0,
    finish: "nonfoil",
    exactPrinting: false,
    ...entry,
  })),
});

describe("proposePlacements", () => {
  test("built decks get copies first, then the deck changed most recently", () => {
    const decks = [
      deck("old", [{}], { updatedAt: new Date(1) }),
      deck("built", [{}], { built: true, updatedAt: new Date(0) }),
      deck("new", [{}], { updatedAt: new Date(2) }),
    ];
    const proposal = proposePlacements(decks, [free("c1", "bolt-m10", "oracle:bolt"), free("c2", "bolt-m10", "oracle:bolt")]);
    expect(proposal.placements.map((p) => p.deckId)).toEqual(["built", "new"]);
    expect(proposal.decks.find((d) => d.deckId === "old")).toMatchObject({ filled: 0, missing: 1 });
  });

  test("a copy is never proposed for two decks", () => {
    const proposal = proposePlacements([deck("a", [{}]), deck("b", [{}])], [free("only", "bolt-m10", "oracle:bolt")]);
    expect(proposal.placements).toHaveLength(1);
  });

  test("same printing and finish first, then the same printing, then any version", () => {
    const copies = [
      free("other-art", "bolt-a25", "oracle:bolt"),
      free("same-foil", "bolt-m10", "oracle:bolt", "foil"),
      free("exact", "bolt-m10", "oracle:bolt"),
    ];
    const proposal = proposePlacements([deck("d", [{ count: 3 }])], copies);
    expect(proposal.placements.map((p) => p.copyId)).toEqual(["exact", "same-foil", "other-art"]);
    expect(proposal.placements.map((p) => p.otherVersion)).toEqual([false, true, true]);
  });

  test("an exact-printing row only takes that printing", () => {
    const proposal = proposePlacements([deck("d", [{ exactPrinting: true }])], [free("other-art", "bolt-a25", "oracle:bolt")]);
    expect(proposal.placements).toEqual([]);
    expect(proposal.decks[0]).toMatchObject({ filled: 0, missing: 1 });
  });

  test("proxies fill their slots without a copy, and held copies count as filled", () => {
    const proposal = proposePlacements(
      [deck("d", [{ count: 4, proxies: 1, held: 1 }])],
      [free("c1", "bolt-m10", "oracle:bolt")],
    );
    expect(proposal.placements).toHaveLength(1);
    expect(proposal.decks[0]).toMatchObject({ filled: 2, missing: 1, proxies: 1 });
  });

  test("commander, then main, then side", () => {
    const proposal = proposePlacements(
      [deck("d", [{ board: "side" }, { board: "main" }, { board: "commander" }])],
      [free("c1", "bolt-m10", "oracle:bolt"), free("c2", "bolt-m10", "oracle:bolt")],
    );
    expect(proposal.placements.map((p) => p.board)).toEqual(["commander", "main"]);
  });
});

describe("planOverflow", () => {
  const placed = (id: string, at: number, extra: Partial<{ deckId: string; board: string; oracleKey: string }> = {}) => ({
    id,
    deckId: extra.deckId ?? "blue",
    board: extra.board ?? "main",
    oracleKey: extra.oracleKey ?? "opt",
    createdAt: new Date(at),
  });
  const room = (n: number, extra: Partial<{ deckId: string; board: string; oracleKey: string }> = {}) => ({
    deckId: extra.deckId ?? "blue",
    board: extra.board ?? "main",
    oracleKey: extra.oracleKey ?? "opt",
    room: n,
  });

  test("taking a card from 4 down to 1 frees the 3 newest copies", () => {
    const copies = [placed("a", 1), placed("b", 2), placed("c", 3), placed("d", 4)];
    expect(planOverflow(copies, [room(1)]).sort()).toEqual(["b", "c", "d"]);
  });

  test("a card taken out of the deck frees all its copies", () => {
    expect(planOverflow([placed("a", 1), placed("b", 2)], []).sort()).toEqual(["a", "b"]);
  });

  test("leaves copies alone when the deck still asks for them", () => {
    expect(planOverflow([placed("a", 1), placed("b", 2)], [room(2)])).toEqual([]);
    expect(planOverflow([placed("a", 1)], [room(1, { board: "side" }), room(1)])).toEqual([]);
  });

  test("two printings of one card share the room", () => {
    expect(planOverflow([placed("a", 1), placed("b", 2)], [room(1), room(1)])).toEqual([]);
  });

  test("other decks and boards don't count", () => {
    expect(planOverflow([placed("a", 1, { board: "side" })], [room(1)])).toEqual(["a"]);
    expect(planOverflow([placed("a", 1, { deckId: "red" })], [room(1)])).toEqual(["a"]);
  });
});
