import { describe, expect, test } from "@jest/globals";

import { pickFromPile, pileCopies, pileLine, type Where } from "./piles";
import { type Slot, type SlotCopy } from "./slots";

const copy = (copyId: string, cardId = "dom", finish = "nonfoil"): SlotCopy => ({
  copyId,
  cardId,
  setCode: cardId,
  collectorNumber: "1",
  finish,
  collectionName: "Binder",
});
const free: Where = { kind: "free" };
const inElves: Where = { kind: "deck", deckId: "elves", deckName: "Elves", proposed: false };
const goingToElves: Where = { ...inElves, proposed: true };

describe("pileCopies", () => {
  test("one pile per printing and finish: here first, then free, then in other decks", () => {
    const slots: Slot[] = [{ state: "here", copy: copy("a") }, { state: "elsewhere", ...{ deckId: "elves", deckName: "Elves", proposed: false }, copy: copy("b", "m19") }];
    const piles = pileCopies(slots, [
      { ...copy("c", "a25"), where: free },
      { ...copy("d"), where: free },
      { ...copy("e", "dom", "foil"), where: goingToElves },
    ]);

    expect(piles.map((pile) => [pile.label, pileLine(pile)])).toEqual([
      ["DOM 1 nonfoil", "1 here · 1 free"],
      ["A25 1 nonfoil", "1 free"],
      ["DOM 1 foil", "1 free"],
      ["M19 1 nonfoil", "1 in Elves"],
    ]);
  });

  test("no copies, no piles", () => {
    expect(pileCopies([{ state: "missing" }, { state: "proxy" }], [])).toEqual([]);
  });
});

describe("pickFromPile", () => {
  const pileOf = (slots: Slot[], others: Parameters<typeof pileCopies>[1], key: string) =>
    pileCopies(slots, others).find((pile) => pile.key === key)!;

  test("takes a free copy before one from another deck", () => {
    const slots: Slot[] = [{ state: "missing" }];
    const pile = pileOf(slots, [{ ...copy("a"), where: inElves }, { ...copy("b"), where: goingToElves }, { ...copy("c"), where: free }], "dom|nonfoil");
    expect(pickFromPile(pile, slots)).toMatchObject({ copy: { copyId: "c" }, fromDeck: null, replace: null });
  });

  test("says which deck a copy comes out of", () => {
    const slots: Slot[] = [{ state: "missing" }];
    const pile = pileOf(slots, [{ ...copy("a"), where: inElves }], "dom|nonfoil");
    expect(pickFromPile(pile, slots)).toMatchObject({ fromDeck: "Elves" });
  });

  test("swaps out another version when every slot is filled, never the same one", () => {
    const slots: Slot[] = [{ state: "here", copy: copy("a") }];
    const others = [{ ...copy("b", "m19"), where: free }, { ...copy("c"), where: free }];
    expect(pickFromPile(pileOf(slots, others, "m19|nonfoil"), slots)).toMatchObject({ replace: { copyId: "a" } });
    expect(pickFromPile(pileOf(slots, others, "dom|nonfoil"), slots)).toBeNull();
  });

  test("nothing to put in when every copy is already here, or proxies fill the slots", () => {
    const here: Slot[] = [{ state: "here", copy: copy("a") }, { state: "missing" }];
    expect(pickFromPile(pileOf(here, [], "dom|nonfoil"), here)).toBeNull();
    const proxied: Slot[] = [{ state: "proxy" }];
    expect(pickFromPile(pileOf(proxied, [{ ...copy("b"), where: free }], "dom|nonfoil"), proxied)).toBeNull();
  });
});
