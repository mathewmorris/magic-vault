import prismaMock from "singleton";

import { appRouter } from "../../root";
import { createInnerTRPCContext } from "../../trpc";
import { summarizeByPrinting } from "./copiesByPrinting";

const callerFor = (userId: string | null) => {
  const ctx = createInnerTRPCContext({
    session: userId ? { user: { id: userId, name: "Tester" }, expires: "1" } : null,
  });
  return appRouter.createCaller({ ...ctx, prisma: prismaMock });
};

const printings = [
  { id: "flats-zen", set: "zen", set_name: "Zendikar", collector_number: "214" },
  { id: "flats-mh2", set: "mh2", set_name: "Modern Horizons 2", collector_number: "248" },
  { id: "flats-ktk", set: "ktk", set_name: "Khans of Tarkir", collector_number: "238" },
];

describe("summarizeByPrinting", () => {
  test("says how many of each printing you own and where each one is (issue 181)", () => {
    const rows = summarizeByPrinting(
      "flats-zen",
      printings,
      [
        { cardId: "flats-zen", count: 1, placeId: "c1", name: "Binder" },
        { cardId: "flats-mh2", count: 1, placeId: "c1", name: "Binder" },
      ],
      [{ cardId: "flats-mh2", count: 1, placeId: "d1", name: "Turtle", built: true }],
    );

    expect(rows).toStrictEqual([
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
    ]);
  });

  test("the printing you're looking at comes first even when you own more of another", () => {
    const rows = summarizeByPrinting(
      "flats-ktk",
      printings,
      [
        { cardId: "flats-zen", count: 3, placeId: "c1", name: "Binder" },
        { cardId: "flats-ktk", count: 1, placeId: "c2", name: "Lands" },
      ],
      [],
    );
    expect(rows.map((row) => row.cardId)).toStrictEqual(["flats-ktk", "flats-zen"]);
  });

  test("foil and nonfoil rows in one collection add up to one place", () => {
    const rows = summarizeByPrinting(
      "flats-zen",
      printings,
      [
        { cardId: "flats-zen", count: 1, placeId: "c1", name: "Binder" },
        { cardId: "flats-zen", count: 2, placeId: "c1", name: "Binder" },
      ],
      [],
    );
    expect(rows[0]?.owned).toBe(3);
    expect(rows[0]?.places).toStrictEqual([{ kind: "collection", id: "c1", name: "Binder", count: 3 }]);
  });

  test("nothing owned anywhere gives no rows", () => {
    expect(summarizeByPrinting("flats-zen", printings, [], [])).toStrictEqual([]);
  });
});

describe("card.copiesByPrinting", () => {
  test("needs a signed-in user", async () => {
    await expect(callerFor(null).card.copiesByPrinting({ cardId: "flats-zen" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  test("only reads the signed-in user's own collections and decks", async () => {
    prismaMock.card.findUnique.mockResolvedValue({ id: "flats-zen", oracle_id: "flats" } as never);
    prismaMock.card.findMany
      .mockResolvedValueOnce([{ id: "flats-zen" }, { id: "flats-mh2" }] as never)
      .mockResolvedValueOnce([printings[0], printings[1]] as never);
    prismaMock.cardsOnCollections.findMany.mockResolvedValue([
      { cardId: "flats-mh2", count: 1, collectionId: "c1", collection: { name: "Binder" } },
    ] as never);
    prismaMock.cardsOnDecks.findMany.mockResolvedValue([
      { cardId: "flats-mh2", count: 1, deckId: "d1", deck: { name: "Turtle", built: false } },
    ] as never);

    const rows = await callerFor("u1").card.copiesByPrinting({ cardId: "flats-zen" });

    expect(prismaMock.cardsOnCollections.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cardId: { in: ["flats-zen", "flats-mh2"] }, collection: { userId: "u1", deletedAt: null } },
      }),
    );
    expect(prismaMock.cardsOnDecks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cardId: { in: ["flats-zen", "flats-mh2"] }, deck: { userId: "u1", deletedAt: null } },
      }),
    );
    // You own the Modern Horizons 2 one, not the Zendikar one you're looking at.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ cardId: "flats-mh2", owned: 1, inDecks: 1 });
  });
});
