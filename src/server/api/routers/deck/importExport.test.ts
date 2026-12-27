import prismaMock from "singleton";
import { TRPCError } from "@trpc/server";
import { type CardsOnDecks, type Deck } from "@prisma/client";

import { createInnerTRPCContext } from "../../trpc";
import { appRouter } from "../../root";
import { buildCard } from "../../../testing/cardFixture";
import { deckImportUpsertSql, MAX_DECK_COPIES, mergeDeckEntries } from "./importExport";

describe("deck import and export procedures", () => {
  const userId = "user123";
  const deckId = "deck456";
  const dateNow = new Date();

  const deck: Deck = {
    id: deckId,
    name: "Ragavan Burn",
    format: "modern",
    description: null,
    userId,
    createdAt: dateNow,
    updatedAt: dateNow,
    deletedAt: null,
    built: false,
    shareEnabled: false,
  };

  const solRing = buildCard({
    id: "ring-cmm",
    name: "Sol Ring",
    set: "cmm",
    set_name: "Commander Masters",
    collector_number: "410",
    lang: "en",
    finishes: ["nonfoil", "foil"],
    scryfall_uri: "https://scryfall.com/card/cmm/410/sol-ring",
    image_uris: { small: "https://cards.scryfall.io/small/ring.jpg" },
  });
  const ragavan = buildCard({ id: "ragavan", name: "Ragavan, Nimble Pilferer", set: "mh2", collector_number: "138", lang: "en", layout: "normal" });
  const duress = buildCard({ id: "duress", name: "Duress", set: "m21", collector_number: "96", lang: "en", finishes: ["nonfoil"] });

  const buildEntry = (overrides: Partial<CardsOnDecks> = {}): CardsOnDecks => ({
    deckId,
    cardId: "ring-cmm",
    count: 1,
    board: "main",
    finish: "nonfoil",
    createdAt: dateNow,
    updatedAt: dateNow,
    proxies: 0,
    ...overrides,
  });

  const caller = (id: string = userId) => {
    const ctx = createInnerTRPCContext({ session: { user: { id, name: "John Doe" }, expires: "1" } });
    return appRouter.createCaller({ ...ctx, prisma: prismaMock });
  };

  const forbidden = new TRPCError({ code: "FORBIDDEN", message: "You are not authorized to access this deck" });

  const LIST = "Commander\n1 Ragavan, Nimble Pilferer\n\nDeck\n1 Sol Ring\n2 Sol Ring\n1 Not A Real Card Xyzzy\n\nSideboard\n2 Duress\n";

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.deck.findUnique.mockResolvedValue(deck);
    prismaMock.card.findMany.mockResolvedValue([solRing, ragavan, duress]);
    prismaMock.$transaction.mockResolvedValue([]);
  });

  describe("previewImport", () => {
    test("matches lines onto their boards and lists the rest with a reason", async () => {
      // Act
      const result = await caller().deck.previewImport({ deckId, text: LIST });

      // Assert
      expect(result.format).toBe("text");
      expect(result.matched.map(({ board, count, card }) => `${board}:${count}:${card.name}`)).toEqual([
        "commander:1:Ragavan, Nimble Pilferer",
        "main:1:Sol Ring",
        "main:2:Sol Ring",
        "side:2:Duress",
      ]);
      expect(result.matched[1]).toMatchObject({
        lineNumber: 5,
        raw: "1 Sol Ring",
        card: { id: "ring-cmm", image: "https://cards.scryfall.io/small/ring.jpg", set: "cmm", collectorNumber: "410" },
      });
      expect(result.unmatched).toEqual([
        { lineNumber: 7, raw: "1 Not A Real Card Xyzzy", reason: 'No card named "Not A Real Card Xyzzy" was found' },
      ]);
      expect(result.totals).toEqual({ commander: 1, main: 3, side: 2 });
    });

    test("a Commander deck lists sideboard lines as left out, with the reason", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, format: "commander" });

      const result = await caller().deck.previewImport({ deckId, text: LIST });

      expect(result.matched.map(({ board }) => board)).toEqual(["commander", "main", "main"]);
      expect(result.unmatched).toEqual([
        { lineNumber: 7, raw: "1 Not A Real Card Xyzzy", reason: 'No card named "Not A Real Card Xyzzy" was found' },
        {
          lineNumber: 10,
          raw: "2 Duress",
          reason: "Commander decks don't have a sideboard, so sideboard and maybeboard lines are left out",
        },
      ]);
      expect(result.totals).toEqual({ commander: 1, main: 3, side: 0 });
    });

    test("a second commander that doesn't pair up is left out, with the reason", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, format: "commander" });
      prismaMock.card.findMany.mockResolvedValue([
        { ...solRing, type_line: "Artifact", oracle_text: "{T}: Add {C}{C}." },
        { ...ragavan, type_line: "Legendary Creature — Monkey Pirate", oracle_text: "Dash {1}{R}" },
        duress,
      ]);

      const result = await caller().deck.previewImport({
        deckId,
        text: "Commander\n1 Ragavan, Nimble Pilferer\n1 Sol Ring\n\nDeck\n1 Duress\n",
      });

      expect(result.matched.map(({ board, card }) => `${board}:${card.name}`)).toEqual([
        "commander:Ragavan, Nimble Pilferer",
        "main:Duress",
      ]);
      expect(result.unmatched).toEqual([
        {
          lineNumber: 3,
          raw: "1 Sol Ring",
          reason: expect.stringMatching(/^Ragavan, Nimble Pilferer is already the commander\..*so this line is left out$/) as string,
        },
      ]);
    });

    test("matches a foil line even when the printing has no foil", async () => {
      prismaMock.card.findMany.mockResolvedValue([duress]);

      const result = await caller().deck.previewImport({ deckId, text: "1 Duress (M21) 96 *F*" });

      expect(result.matched).toHaveLength(1);
      expect(result.unmatched).toEqual([]);
    });

    test("turns a CSV it can't read into a bad request", async () => {
      await expect(caller().deck.previewImport({ deckId, text: "Count,Name\n1,Sol Ring" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    test("won't preview someone else's deck", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, userId: "someone-else" });

      await expect(caller().deck.previewImport({ deckId, text: LIST })).rejects.toStrictEqual(forbidden);
      expect(prismaMock.card.findMany).not.toHaveBeenCalled();
    });
  });

  describe("applyImport", () => {
    test("adds merged entries in one transaction and counts what went in", async () => {
      const result = await caller().deck.applyImport({ deckId, text: LIST, mode: "add" });

      expect(result).toEqual({ entries: 3, cards: 6 });
      expect(prismaMock.$executeRaw).toHaveBeenCalledWith(
        deckImportUpsertSql(deckId, [
          { cardId: "ragavan", board: "commander", count: 1 },
          { cardId: "ring-cmm", board: "main", count: 3 },
          { cardId: "duress", board: "side", count: 2 },
        ]),
      );
      expect(prismaMock.cardsOnDecks.deleteMany).not.toHaveBeenCalled();
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.$transaction.mock.calls[0]?.[0]).toHaveLength(2);
    });

    test("a Commander deck doesn't import sideboard lines", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, format: "commander" });
      prismaMock.cardsOnDecks.findMany.mockResolvedValue([]);

      const result = await caller().deck.applyImport({ deckId, text: LIST, mode: "add" });

      expect(result).toEqual({ entries: 2, cards: 4 });
      expect(prismaMock.$executeRaw).toHaveBeenCalledWith(
        deckImportUpsertSql(deckId, [
          { cardId: "ragavan", board: "commander", count: 1 },
          { cardId: "ring-cmm", board: "main", count: 3 },
        ]),
      );
    });

    test("replace empties the deck first, in the same transaction", async () => {
      await caller().deck.applyImport({ deckId, text: LIST, mode: "replace" });

      expect(prismaMock.cardsOnDecks.deleteMany).toHaveBeenCalledWith({ where: { deckId } });
      expect(prismaMock.$transaction.mock.calls[0]?.[0]).toHaveLength(3);
    });

    test("refuses a list where nothing matched", async () => {
      await expect(
        caller().deck.applyImport({ deckId, text: "1 Not A Real Card Xyzzy", mode: "add" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    test("won't change someone else's deck", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, userId: "someone-else" });

      await expect(caller().deck.applyImport({ deckId, text: LIST, mode: "replace" })).rejects.toStrictEqual(forbidden);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("exportList", () => {
    test("writes the deck in the format asked for", async () => {
      prismaMock.cardsOnDecks.findMany.mockResolvedValue([
        buildEntry({ cardId: "ring-cmm", count: 1 }),
        buildEntry({ cardId: "duress", board: "side", count: 2 }),
        buildEntry({ cardId: "ragavan", board: "commander" }),
        buildEntry({ cardId: "gone" }),
      ]);

      const text = await caller().deck.exportList({ deckId, format: "text" });
      const arena = await caller().deck.exportList({ deckId, format: "arena" });

      expect(text).toBe("Commander\n1 Ragavan, Nimble Pilferer\n\nDeck\n1 Sol Ring\n\nSideboard\n2 Duress\n");
      expect(arena).toContain("1 Sol Ring (CMM) 410");
    });

    test("exports an empty deck as nothing", async () => {
      prismaMock.cardsOnDecks.findMany.mockResolvedValue([]);

      await expect(caller().deck.exportList({ deckId, format: "moxfield" })).resolves.toBe(
        "Count,Name,Edition,Collector Number,Foil,Board\r\n",
      );
      expect(prismaMock.card.findMany).not.toHaveBeenCalled();
    });

    test("won't export someone else's deck", async () => {
      prismaMock.deck.findUnique.mockResolvedValue({ ...deck, userId: "someone-else" });

      await expect(caller().deck.exportList({ deckId, format: "text" })).rejects.toStrictEqual(forbidden);
    });

    test("exports a deck someone shared with you (issue 176)", async () => {
      process.env.NEXT_PUBLIC_FEATURE_DECK_SHARING = "on";
      try {
        prismaMock.deck.findUnique.mockResolvedValue({ ...deck, userId: "someone-else", shareEnabled: true });
        prismaMock.cardsOnDecks.findMany.mockResolvedValue([buildEntry({ cardId: "ring-cmm", count: 1 })]);

        await expect(caller().deck.exportList({ deckId, format: "text" })).resolves.toContain("1 Sol Ring");
      } finally {
        delete process.env.NEXT_PUBLIC_FEATURE_DECK_SHARING;
      }
    });
  });
});

describe("mergeDeckEntries", () => {
  test("adds counts per card and board and caps them", () => {
    const merged = mergeDeckEntries([
      { cardId: "a", board: "main", count: 200 },
      { cardId: "a", board: "side", count: 1 },
      { cardId: "a", board: "main", count: 100 },
      { cardId: "b", board: "main", count: 9999 },
    ]);

    expect(merged).toEqual([
      { cardId: "a", board: "main", count: MAX_DECK_COPIES },
      { cardId: "a", board: "side", count: 1 },
      { cardId: "b", board: "main", count: MAX_DECK_COPIES },
    ]);
  });
});
