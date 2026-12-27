import { describe, expect, test } from "@jest/globals";

import { buildSlots, copyLabel, groupSlots, showAdded, slotCounts, summaryLine, type SlotCopy } from "./slots";

const copy = (copyId: string, extra: Partial<SlotCopy> = {}): SlotCopy => ({
  copyId,
  cardId: "bolt-m10",
  setCode: "m10",
  collectorNumber: "146",
  finish: "nonfoil",
  collectionName: "Binder",
  ...extra,
});

describe("buildSlots", () => {
  test("fills in order: here, proxies, would go here, another deck, then missing", () => {
    const slots = buildSlots({
      count: 6,
      proxies: 1,
      here: [copy("a")],
      proposedHere: [copy("b")],
      elsewhere: [{ deckId: "elves", deckName: "Elves", proposed: false, copy: copy("c") }],
    });
    expect(slots.map((slot) => slot.state)).toEqual(["here", "proxy", "proposed", "elsewhere", "missing", "missing"]);
    expect(slotCounts(slots)).toEqual({ here: 1, proposed: 1, proxy: 1, elsewhere: 1, missing: 2 });
  });

  test("never shows more slots than the deck asks for, and proxies never go over the count", () => {
    const slots = buildSlots({ count: 2, proxies: 5, here: [copy("a")], proposedHere: [copy("b")], elsewhere: [] });
    expect(slots.map((slot) => slot.state)).toEqual(["here", "proxy"]);
  });

  test("a count of zero has no slots", () => {
    expect(buildSlots({ count: 0, proxies: 0, here: [], proposedHere: [], elsewhere: [] })).toEqual([]);
  });
});

describe("copyLabel", () => {
  test("set code in capitals, number and finish", () => {
    expect(copyLabel(copy("a", { finish: "foil" }))).toBe("M10 146 foil");
  });

  test("just the finish when the printing has no set stored", () => {
    expect(copyLabel({ setCode: null, collectorNumber: null, finish: "nonfoil" })).toBe("nonfoil");
  });
});

describe("summaryLine", () => {
  test("names only the parts that aren't zero", () => {
    expect(summaryLine({ here: 2, proxy: 1, proposed: 0, elsewhere: 0, missing: 1 }, 4)).toBe(
      "4 in deck · 2 here + 1 proxy · 1 missing",
    );
  });

  test("copies not placed yet read as would go here", () => {
    expect(summaryLine({ here: 0, proxy: 0, proposed: 3, elsewhere: 1, missing: 0 }, 4)).toBe(
      "4 in deck · 3 would go here · 1 in another deck",
    );
  });
});

describe("groupSlots", () => {
  test("lines that read the same fold into one with a count", () => {
    const slots = buildSlots({
      count: 6,
      proxies: 0,
      here: [],
      proposedHere: [copy("a"), copy("b"), copy("c", { finish: "foil" })],
      elsewhere: [],
    });
    expect(groupSlots(slots).map((group) => [group.slot.state, group.count])).toEqual([
      ["proposed", 2],
      ["proposed", 1],
      ["missing", 3],
    ]);
  });

  test("copies in different decks stay apart", () => {
    const slots = buildSlots({
      count: 2,
      proxies: 0,
      here: [],
      proposedHere: [],
      elsewhere: [
        { deckId: "elves", deckName: "Elves", proposed: false, copy: copy("a") },
        { deckId: "burn", deckName: "Burn", proposed: false, copy: copy("b") },
      ],
    });
    expect(groupSlots(slots)).toHaveLength(2);
  });
});

describe("showAdded", () => {
  test("fills missing slots with ready-to-put-in copies right away", () => {
    const slots = buildSlots({ count: 3, proxies: 0, here: [copy("a")], proposedHere: [], elsewhere: [] });
    const data = { cardId: "bolt-m10", slots, counts: slotCounts(slots) };
    const shown = showAdded(data, { finish: "foil", quantity: 2, collectionName: "Trade Binder" });
    expect(shown.slots.map((slot) => slot.state)).toEqual(["here", "proposed", "proposed"]);
    expect(shown.counts).toMatchObject({ here: 1, proposed: 2, missing: 0 });
    expect(shown.slots[1]).toMatchObject({ copy: { finish: "foil", collectionName: "Trade Binder" } });
  });

  test("never fills more than what's missing", () => {
    const slots = buildSlots({ count: 2, proxies: 0, here: [copy("a")], proposedHere: [], elsewhere: [] });
    const shown = showAdded({ cardId: "bolt-m10", slots, counts: slotCounts(slots) }, { finish: "nonfoil", quantity: 3, collectionName: "Binder" });
    expect(shown.counts).toMatchObject({ here: 1, proposed: 1, missing: 0 });
  });
});
