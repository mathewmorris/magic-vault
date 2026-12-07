import prismaMock from "singleton";
import { type Card } from "@prisma/client";

import { appRouter } from "../../root";
import { createInnerTRPCContext } from "../../trpc";
import { OWNED_MAX_CARDS, summarizeOwnership } from "./owned";

type IdOracle = Pick<Card, "id" | "oracle_id">;

const callerFor = (userId: string | null) => {
  const ctx = createInnerTRPCContext({
    session: userId ? { user: { id: userId, name: "Tester" }, expires: "1" } : null,
  });
  return appRouter.createCaller({ ...ctx, prisma: prismaMock });
};

describe("summarizeOwnership", () => {
  const oracleOf = new Map<string, string | null>([
    ["bolt-a25", "bolt"],
    ["bolt-lea", "bolt"],
    ["ring", "ring"],
    ["orphan", null],
  ]);

  test("counts this printing and every printing, and says where", () => {
    const result = summarizeOwnership(
      ["bolt-a25"],
      oracleOf,
      [
        { cardId: "bolt-a25", count: 2, placeId: "c1", name: "Trade binder" },
        { cardId: "bolt-lea", count: 1, placeId: "c2", name: "Elves" },
        { cardId: "ring", count: 4, placeId: "c1", name: "Trade binder" },
      ],
      [
        { cardId: "bolt-lea", count: 1, placeId: "d1", name: "Burn" },
        { cardId: "bolt-a25", count: 3, placeId: "d1", name: "Burn" },
      ],
    );

    expect(result).toStrictEqual({
      "bolt-a25": {
        thisPrinting: 2,
        anyPrinting: 3,
        inCollections: [
          { collectionId: "c1", name: "Trade binder", count: 2, thisPrinting: 2 },
          { collectionId: "c2", name: "Elves", count: 1, thisPrinting: 0 },
        ],
        inDecks: [{ deckId: "d1", name: "Burn", built: false, count: 4, thisPrinting: 3 }],
      },
    });
  });

  test("a card without an oracle id only matches itself", () => {
    const result = summarizeOwnership(
      ["orphan"],
      oracleOf,
      [
        { cardId: "orphan", count: 1, placeId: "c1", name: "Trade binder" },
        { cardId: "bolt-lea", count: 1, placeId: "c1", name: "Trade binder" },
      ],
      [],
    );

    expect(result.orphan).toMatchObject({ thisPrinting: 1, anyPrinting: 1, inDecks: [] });
  });

  test("cards you don't have come back as zero", () => {
    expect(summarizeOwnership(["ring"], oracleOf, [], [])).toStrictEqual({
      ring: { thisPrinting: 0, anyPrinting: 0, inCollections: [], inDecks: [] },
    });
  });
});

describe("card.owned", () => {
  test("needs a signed-in user", async () => {
    await expect(callerFor(null).card.owned({ cardIds: ["a"] })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  test(`takes at most ${OWNED_MAX_CARDS} cards`, async () => {
    const cardIds = Array.from({ length: OWNED_MAX_CARDS + 1 }, (_, i) => `card-${i}`);
    await expect(callerFor("me").card.owned({ cardIds })).rejects.toThrow();
    expect(prismaMock.card.findMany).not.toHaveBeenCalled();
  });

  test("asks for nothing when given no cards", async () => {
    await expect(callerFor("me").card.owned({ cardIds: [] })).resolves.toStrictEqual({});
    expect(prismaMock.card.findMany).not.toHaveBeenCalled();
  });

  test("looks up other printings, then only the user's live collections and decks", async () => {
    prismaMock.card.findMany
      .mockResolvedValueOnce([{ id: "bolt-a25", oracle_id: "bolt" }] as IdOracle[] as Card[])
      .mockResolvedValueOnce([
        { id: "bolt-a25", oracle_id: "bolt" },
        { id: "bolt-lea", oracle_id: "bolt" },
      ] as IdOracle[] as Card[]);
    prismaMock.cardsOnCollections.findMany.mockResolvedValue([
      { cardId: "bolt-lea", count: 2, collectionId: "c1", collection: { name: null } },
    ] as never);
    prismaMock.cardsOnDecks.findMany.mockResolvedValue([
      { cardId: "bolt-a25", count: 4, deckId: "d1", deck: { name: "Burn", built: false } },
    ] as never);

    const result = await callerFor("me").card.owned({ cardIds: ["bolt-a25", "bolt-a25"] });

    expect(result).toStrictEqual({
      "bolt-a25": {
        thisPrinting: 0,
        anyPrinting: 2,
        inCollections: [{ collectionId: "c1", name: "Untitled collection", count: 2, thisPrinting: 0 }],
        inDecks: [{ deckId: "d1", name: "Burn", built: false, count: 4, thisPrinting: 4 }],
      },
    });
    expect(prismaMock.card.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { oracle_id: { in: ["bolt"] } } }),
    );
    expect(prismaMock.cardsOnCollections.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cardId: { in: ["bolt-a25", "bolt-lea"] }, collection: { userId: "me", deletedAt: null } },
      }),
    );
    expect(prismaMock.cardsOnDecks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cardId: { in: ["bolt-a25", "bolt-lea"] }, deck: { userId: "me", deletedAt: null } },
      }),
    );
  });

  test("skips the printings lookup when no card has an oracle id", async () => {
    prismaMock.card.findMany.mockResolvedValueOnce([{ id: "x", oracle_id: null }] as IdOracle[] as Card[]);
    prismaMock.cardsOnCollections.findMany.mockResolvedValue([]);
    prismaMock.cardsOnDecks.findMany.mockResolvedValue([]);

    const result = await callerFor("me").card.owned({ cardIds: ["x"] });

    expect(result.x?.anyPrinting).toBe(0);
    expect(prismaMock.card.findMany).toHaveBeenCalledTimes(1);
  });
});
