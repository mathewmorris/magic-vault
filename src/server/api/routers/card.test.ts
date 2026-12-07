import prismaMock from "singleton";
import { Prisma } from "@prisma/client";
import { createInnerTRPCContext } from "../trpc";
import { appRouter } from "../root";
import { isScryfallFallbackEnabled, scryfall } from "../../scryfall/client";
import { buildCard, emptyCardRowFields } from "../../testing/cardFixture";
import { affiliateConfig } from "../../affiliate";
import { buyLinks } from "~/utils/buyLinks";
import { PRICE_HISTORY_LIMIT, PRINTINGS_LIMIT } from "./card";
import { type CardSearchRow } from "../../search/buildCardSearch";

jest.mock("../../scryfall/client", () => ({
  ...jest.requireActual<object>("../../scryfall/client"),
  isScryfallFallbackEnabled: jest.fn(() => false),
  scryfall: { searchByName: jest.fn(), getRulings: jest.fn() },
}));

const fallbackEnabled = isScryfallFallbackEnabled as jest.MockedFunction<
  typeof isScryfallFallbackEnabled
>;
const searchByName = scryfall.searchByName as jest.MockedFunction<
  typeof scryfall.searchByName
>;
const getRulings = scryfall.getRulings as jest.MockedFunction<typeof scryfall.getRulings>;

jest.mock("../../affiliate", () => ({ affiliateConfig: jest.fn(() => ({ enabled: false })) }));
const mockedAffiliateConfig = affiliateConfig as jest.MockedFunction<typeof affiliateConfig>;

describe("card procedures", () => {
  const callerWithoutSession = () => {
    const ctx = createInnerTRPCContext({ session: null });
    return appRouter.createCaller({ ...ctx, prisma: prismaMock });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    fallbackEnabled.mockReturnValue(false);
    mockedAffiliateConfig.mockReturnValue({ enabled: false });
    prismaMock.cardPriceHistory.findMany.mockResolvedValue([]);
  });

  describe("byId", () => {
    test("returns the card with its other printings", async () => {
      const card = buildCard({ id: "a", oracle_id: "oracle-1", set: "lea" });
      const printings = [
        {
          id: "b",
          name: "Black Lotus",
          set: "leb",
          set_name: "Limited Edition Beta",
          collector_number: "233",
          rarity: "rare",
          released_at: "1993-10-01",
          image_uris: null,
          card_faces: null,
          finishes: ["nonfoil"],
          price: { prices: { usd: "30000.00" } },
        },
      ];
      prismaMock.card.findUnique.mockResolvedValue(card);
      prismaMock.card.findMany.mockResolvedValue(printings as never);

      const result = await callerWithoutSession().card.byId({ id: "a" });

      expect(result).toStrictEqual({
        ...card,
        priceHistory: [],
        printings,
        hasMorePrintings: false,
        buyLinks: buyLinks(card),
      });
      expect(prismaMock.card.findUnique).toHaveBeenCalledWith({
        where: { id: "a" },
        include: { price: { select: { prices: true } } },
      });
    });

    test("asks for other printings of the same oracle card, newest first, list columns only", async () => {
      prismaMock.card.findUnique.mockResolvedValue(buildCard({ id: "a", oracle_id: "oracle-1" }));
      prismaMock.card.findMany.mockResolvedValue([]);

      await callerWithoutSession().card.byId({ id: "a" });

      expect(prismaMock.card.findMany).toHaveBeenCalledWith({
        where: { oracle_id: "oracle-1", id: { not: "a" } },
        select: {
          id: true,
          name: true,
          set: true,
          set_name: true,
          collector_number: true,
          rarity: true,
          released_at: true,
          image_uris: true,
          card_faces: true,
          finishes: true,
          price: { select: { prices: true } },
        },
        orderBy: [{ released_at: { sort: "desc", nulls: "last" } }, { id: "asc" }],
        take: PRINTINGS_LIMIT + 1,
      });
    });

    test("caps printings and says there are more", async () => {
      prismaMock.card.findUnique.mockResolvedValue(buildCard({ id: "a", oracle_id: "oracle-1" }));
      const many = Array.from({ length: PRINTINGS_LIMIT + 1 }, (_, i) => ({ id: `p${i}` }));
      prismaMock.card.findMany.mockResolvedValue(many as never);

      const result = await callerWithoutSession().card.byId({ id: "a" });

      expect(result.printings).toHaveLength(PRINTINGS_LIMIT);
      expect(result.hasMorePrintings).toBe(true);
    });

    test("skips the printings query for cards without an oracle_id", async () => {
      const card = buildCard({ id: "a" });
      prismaMock.card.findUnique.mockResolvedValue(card);

      const result = await callerWithoutSession().card.byId({ id: "a" });

      expect(result).toStrictEqual({
        ...card,
        priceHistory: [],
        printings: [],
        hasMorePrintings: false,
        buyLinks: buyLinks(card),
      });
      expect(prismaMock.card.findMany).not.toHaveBeenCalled();
    });

    test("returns this printing's price changes oldest first, days as YYYY-MM-DD", async () => {
      prismaMock.card.findUnique.mockResolvedValue(buildCard({ id: "a" }));
      prismaMock.cardPriceHistory.findMany.mockResolvedValue([
        { cardId: "a", day: new Date("2026-12-03T00:00:00Z"), usd: 175, usdFoil: 400, usdEtched: null },
        { cardId: "a", day: new Date("2026-12-01T00:00:00Z"), usd: 150, usdFoil: 400, usdEtched: null },
      ]);

      const result = await callerWithoutSession().card.byId({ id: "a" });

      expect(result.priceHistory).toEqual([
        { cardId: "a", day: "2026-12-01", usd: 150, usdFoil: 400, usdEtched: null },
        { cardId: "a", day: "2026-12-03", usd: 175, usdFoil: 400, usdEtched: null },
      ]);
      expect(prismaMock.cardPriceHistory.findMany).toHaveBeenCalledWith({
        where: { cardId: "a" },
        select: { day: true, usd: true, usdFoil: true, usdEtched: true },
        orderBy: { day: "desc" },
        take: PRICE_HISTORY_LIMIT,
      });
    });

    test("buy links carry no affiliate tracking while the switch is off", async () => {
      prismaMock.card.findUnique.mockResolvedValue(buildCard({ id: "a" }));

      const result = await callerWithoutSession().card.byId({ id: "a" });

      expect(result.buyLinks.map((link) => link.store)).toEqual(["tcgplayer", "cardkingdom", "cardmarket"]);
      expect(result.buyLinks.some((link) => link.affiliate)).toBe(false);
    });

    test("buy links use the affiliate settings when the switch is on", async () => {
      mockedAffiliateConfig.mockReturnValue({ enabled: true, cardKingdomPartner: "magicvault" });
      prismaMock.card.findUnique.mockResolvedValue(buildCard({ id: "a" }));

      const result = await callerWithoutSession().card.byId({ id: "a" });

      const ck = result.buyLinks.find((link) => link.store === "cardkingdom");
      expect(ck?.affiliate).toBe(true);
      expect(ck?.href).toContain("partner=magicvault");
    });

    test("throws NOT_FOUND for an unknown id", async () => {
      prismaMock.card.findUnique.mockResolvedValue(null);

      await expect(callerWithoutSession().card.byId({ id: "missing" })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      expect(prismaMock.card.findMany).not.toHaveBeenCalled();
    });
  });

  describe("rulings", () => {
    const id = "bd8fa327-dd41-4737-8f19-2cf5eb1f7cdd";
    const oracleId = "f97e405d-4c24-4d4d-9e19-e349c073113c";
    const rulings = [{ source: "wotc", published_at: "2004-10-04", comment: "A ruling." }];

    beforeEach(() => {
      fallbackEnabled.mockReturnValue(true);
      // By default the card is known but rulings were never synced.
      prismaMock.card.findUnique.mockResolvedValue({ oracle_id: oracleId, card_faces: null } as never);
      prismaMock.cardRuling.findMany.mockResolvedValue([]);
      prismaMock.syncState.findUnique.mockResolvedValue(null);
    });

    test("returns the synced rulings without calling Scryfall", async () => {
      prismaMock.cardRuling.findMany.mockResolvedValue([{ oracle_id: oracleId, rulings }] as never);

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual(rulings);
      expect(getRulings).not.toHaveBeenCalled();
    });

    test("returns [] without calling Scryfall once synced and the card has none", async () => {
      prismaMock.syncState.findUnique.mockResolvedValue({ name: "rulings" } as never);

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual([]);
      expect(getRulings).not.toHaveBeenCalled();
    });

    test("asks Scryfall before the first sync", async () => {
      getRulings.mockResolvedValue({ status: "ok", rulings });

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual(rulings);
      expect(getRulings).toHaveBeenCalledWith(id);
    });

    test("asks Scryfall for a card that isn't in the table", async () => {
      prismaMock.card.findUnique.mockResolvedValue(null);
      getRulings.mockResolvedValue({ status: "ok", rulings });

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual(rulings);
    });

    test("returns [] without calling Scryfall for an id that isn't a UUID", async () => {
      prismaMock.card.findUnique.mockResolvedValue(null);
      await expect(callerWithoutSession().card.rulings({ id: "../search" })).resolves.toStrictEqual([]);
      expect(getRulings).not.toHaveBeenCalled();
    });

    test("returns [] without calling Scryfall when Scryfall calls are turned off", async () => {
      fallbackEnabled.mockReturnValue(false);

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual([]);
      expect(getRulings).not.toHaveBeenCalled();
    });

    test("returns [] when Scryfall skips the id", async () => {
      getRulings.mockResolvedValue({ status: "skipped", reason: "not a Scryfall card id" });

      await expect(callerWithoutSession().card.rulings({ id })).resolves.toStrictEqual([]);
    });

    test.each([
      [{ status: "rate_limited" as const }, "TOO_MANY_REQUESTS"],
      [{ status: "error" as const, message: "Scryfall returned 503" }, "INTERNAL_SERVER_ERROR"],
    ])("fails rather than saying there are none when Scryfall answers %j", async (outcome, code) => {
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      getRulings.mockResolvedValue(outcome);

      await expect(callerWithoutSession().card.rulings({ id })).rejects.toMatchObject({ code });
    });

    test("fails when the client throws", async () => {
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      getRulings.mockRejectedValue(new Error("boom"));

      await expect(callerWithoutSession().card.rulings({ id })).rejects.toMatchObject({
        code: "INTERNAL_SERVER_ERROR",
      });
    });
  });

  describe("findMany", () => {
    test("returns cards matching the requested ids", async () => {
      const cards = [buildCard({ id: "a" }), buildCard({ id: "b", name: "Mox Pearl" })];
      prismaMock.card.findMany.mockResolvedValue(cards);

      const caller = callerWithoutSession();

      await expect(
        caller.card.findMany({ cardIds: ["a", "b"] })
      ).resolves.toStrictEqual(cards);

      expect(prismaMock.card.findMany).toHaveBeenCalledWith({
        where: { id: { in: ["a", "b"] } },
      });
    });

    test("returns empty array when no ids match", async () => {
      prismaMock.card.findMany.mockResolvedValue([]);

      const caller = callerWithoutSession();

      await expect(
        caller.card.findMany({ cardIds: ["missing"] })
      ).resolves.toStrictEqual([]);
    });
  });

  describe("search", () => {
    test("returns items and no cursor when result count is at or below limit", async () => {
      const cards = [buildCard({ id: "a" }), buildCard({ id: "b" })];
      prismaMock.card.findMany.mockResolvedValue(cards);

      const caller = callerWithoutSession();

      const result = await caller.card.search({ name: "lotus", limit: 50 });

      expect(result).toStrictEqual({ items: cards, nextCursor: undefined });
      expect(prismaMock.card.findMany).toHaveBeenCalledWith({
        take: 51,
        where: { name: { contains: "lotus", mode: "insensitive" } },
        cursor: undefined,
        orderBy: { id: "asc" },
      });
    });

    test("pops the extra item and returns its id as nextCursor when over limit", async () => {
      const cards = [
        buildCard({ id: "a" }),
        buildCard({ id: "b" }),
        buildCard({ id: "c" }),
      ];
      prismaMock.card.findMany.mockResolvedValue(cards);

      const caller = callerWithoutSession();

      const result = await caller.card.search({ name: "lotus", limit: 2 });

      expect(result.items).toStrictEqual([cards[0], cards[1]]);
      expect(result.nextCursor).toBe("c");
    });

    test("forwards cursor to prisma when paginating", async () => {
      prismaMock.card.findMany.mockResolvedValue([]);

      const caller = callerWithoutSession();

      await caller.card.search({ name: "lotus", limit: 10, cursor: "page-2" });

      expect(prismaMock.card.findMany).toHaveBeenCalledWith({
        take: 11,
        where: { name: { contains: "lotus", mode: "insensitive" } },
        cursor: { id: "page-2" },
        orderBy: { id: "asc" },
      });
    });

    test("rejects empty name input via zod", async () => {
      const caller = callerWithoutSession();

      await expect(caller.card.search({ name: "" })).rejects.toThrow();
    });
  });
  describe("addNames", () => {
    test("lists the exact name first, then names from a typed set, then the rest", async () => {
      prismaMock.$queryRaw
        .mockResolvedValueOnce([
          { name: "Swiftfoot Boots", printings: 4, id: "boots-c21" },
          { name: "Swiftfoot Boots Deluxe", printings: 1, id: "deluxe" },
        ])
        .mockResolvedValueOnce([{ name: "Swiftfoot Boots", printings: 1, id: "boots-cma" }]);
      prismaMock.card.findMany
        .mockResolvedValueOnce([{ set: "cma" }] as never)
        .mockResolvedValueOnce([
          buildCard({ id: "boots-c21", name: "Swiftfoot Boots" }),
          buildCard({ id: "deluxe", name: "Swiftfoot Boots Deluxe" }),
          buildCard({ id: "boots-cma", name: "Swiftfoot Boots" }),
        ]);

      const result = await callerWithoutSession().card.addNames({ q: "swiftfoot boots cma" });

      expect(result.items.map((item) => [item.name, item.set, item.printings])).toStrictEqual([
        ["Swiftfoot Boots", "cma", 1],
        ["Swiftfoot Boots", null, 4],
        ["Swiftfoot Boots Deluxe", null, 1],
      ]);
      expect(result.nextCursor).toBeNull();
    });

    test("puts an exact name above a set reading", async () => {
      prismaMock.$queryRaw
        .mockResolvedValueOnce([{ name: "War Elemental", printings: 1, id: "war-elemental" }])
        .mockResolvedValueOnce([{ name: "Elemental Thing", printings: 1, id: "thing" }]);
      prismaMock.card.findMany
        .mockResolvedValueOnce([{ set: "war" }] as never)
        .mockResolvedValueOnce([
          buildCard({ id: "war-elemental", name: "War Elemental" }),
          buildCard({ id: "thing", name: "Elemental Thing" }),
        ]);

      const result = await callerWithoutSession().card.addNames({ q: "war elemental" });

      expect(result.items.map((item) => item.name)).toStrictEqual(["War Elemental", "Elemental Thing"]);
    });

    test("skips the set reading when no such set exists, and pages", async () => {
      const rows = Array.from({ length: 21 }, (_, i) => ({ name: `Terror ${i}`, printings: 1, id: `t${i}` }));
      prismaMock.$queryRaw.mockResolvedValueOnce(rows);
      prismaMock.card.findMany.mockResolvedValueOnce([]);
      prismaMock.card.findMany.mockResolvedValueOnce(rows.map((row) => buildCard({ id: row.id, name: row.name })));

      const result = await callerWithoutSession().card.addNames({ q: "zzz terror" });

      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      expect(result.items).toHaveLength(20);
      expect(result.nextCursor).toBe(20);
    });

    test("rejects a one-letter search", async () => {
      await expect(callerWithoutSession().card.addNames({ q: "t" })).rejects.toThrow();
    });
  });

  describe("printings", () => {
    test("lists one name's printings newest first, narrowed to a set when asked", async () => {
      prismaMock.card.findMany.mockResolvedValue([buildCard({ id: "boots-cma", name: "Swiftfoot Boots" })]);

      const result = await callerWithoutSession().card.printings({ name: "Swiftfoot Boots", set: "cma", number: "233" });

      expect(result.nextCursor).toBeNull();
      expect(prismaMock.card.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { name: "Swiftfoot Boots", set: "cma", collector_number: { equals: "233", mode: "insensitive" } },
          orderBy: [{ released_at: { sort: "desc", nulls: "last" } }, { set: "asc" }, { collector_number: "asc" }, { id: "asc" }],
          skip: 0,
          take: 31,
        }),
      );
    });

    test("pages with a cursor", async () => {
      prismaMock.card.findMany.mockResolvedValue(
        Array.from({ length: 31 }, (_, i) => buildCard({ id: `p${i}`, name: "Terror" })),
      );

      const result = await callerWithoutSession().card.printings({ name: "Terror", cursor: 30 });

      expect(result.items).toHaveLength(30);
      expect(result.nextCursor).toBe(60);
      expect(prismaMock.card.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 30 }));
    });
  });

  describe("search Scryfall fallback", () => {
    const scryfallCard = {
      id: "new-1",
      name: "Brand New Card",
      scryfall_uri: "https://scryfall.com/card/new/1/brand-new-card",
      image_status: "highres_scan",
      layout: "normal",
      image_uris: { small: "https://cards.scryfall.io/small/new.jpg" },
    };

    beforeEach(() => {
      fallbackEnabled.mockReturnValue(true);
    });

    test("does not call Scryfall when the flag is off", async () => {
      fallbackEnabled.mockReturnValue(false);
      prismaMock.card.findMany.mockResolvedValue([]);

      const result = await callerWithoutSession().card.search({ name: "brand new" });

      expect(result).toStrictEqual({ items: [], nextCursor: undefined });
      expect(searchByName).not.toHaveBeenCalled();
    });

    test("does not call Scryfall when local results exist", async () => {
      prismaMock.card.findMany.mockResolvedValue([buildCard()]);

      await callerWithoutSession().card.search({ name: "lotus" });

      expect(searchByName).not.toHaveBeenCalled();
    });

    test("does not call Scryfall for later pages", async () => {
      prismaMock.card.findMany.mockResolvedValue([]);

      await callerWithoutSession().card.search({ name: "lotus", cursor: "page-2" });

      expect(searchByName).not.toHaveBeenCalled();
    });

    test("caches Scryfall results on a local miss and returns them", async () => {
      const stored = buildCard({ id: "new-1", name: "Brand New Card" });
      prismaMock.card.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([stored]);
      prismaMock.card.createMany.mockResolvedValue({ count: 1 });
      searchByName.mockResolvedValue({ status: "ok", cards: [scryfallCard] });

      const result = await callerWithoutSession().card.search({ name: "brand new" });

      expect(searchByName).toHaveBeenCalledWith("brand new");
      expect(prismaMock.card.createMany).toHaveBeenCalledWith({
        data: [
          {
            id: "new-1",
            name: "Brand New Card",
            scryfall_uri: "https://scryfall.com/card/new/1/brand-new-card",
            image_status: "highres_scan",
            layout: "normal",
            image_uris: { small: "https://cards.scryfall.io/small/new.jpg" },
            card_faces: Prisma.DbNull,
            all_parts: Prisma.DbNull,
            ...emptyCardRowFields,
          },
        ],
        skipDuplicates: true,
      });
      expect(prismaMock.cardPrice.createMany).toHaveBeenCalledWith({
        data: [{ cardId: "new-1", prices: Prisma.DbNull }],
        skipDuplicates: true,
      });
      expect(prismaMock.card.findMany).toHaveBeenCalledTimes(2);
      expect(result).toStrictEqual({ items: [stored], nextCursor: undefined });
    });

    test.each([
      [{ status: "not_found" as const }],
      [{ status: "rate_limited" as const }],
      [{ status: "skipped" as const, reason: "query too short" }],
      [{ status: "error" as const, message: "Scryfall returned 503" }],
    ])("returns the empty local result when Scryfall answers %j", async (outcome) => {
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      prismaMock.card.findMany.mockResolvedValue([]);
      searchByName.mockResolvedValue(outcome);

      const result = await callerWithoutSession().card.search({ name: "nothing here" });

      expect(result).toStrictEqual({ items: [], nextCursor: undefined });
      expect(prismaMock.card.createMany).not.toHaveBeenCalled();
      expect(prismaMock.card.findMany).toHaveBeenCalledTimes(1);
    });

    test("still answers when caching fails", async () => {
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      prismaMock.card.findMany.mockResolvedValue([]);
      prismaMock.card.createMany.mockRejectedValue(new Error("db down"));
      searchByName.mockResolvedValue({ status: "ok", cards: [scryfallCard] });

      const result = await callerWithoutSession().card.search({ name: "brand new" });

      expect(result).toStrictEqual({ items: [], nextCursor: undefined });
    });
  });

  describe("searchAdvanced", () => {
    const row = (id: string, overrides: Partial<CardSearchRow> = {}): CardSearchRow => ({
      id,
      name: `Card ${id}`,
      scryfall_uri: `https://scryfall.com/card/x/${id}`,
      mana_cost: "{R}",
      type_line: "Instant",
      set: "lea",
      set_name: "Limited Edition Alpha",
      rarity: "common",
      image_uris: { small: `https://cards.scryfall.io/small/${id}.jpg` },
      card_faces: null,
      oracle_id: `oracle-${id}`,
      collector_number: "161",
      finishes: ["nonfoil"],
      prices: { usd: "1.00" },
      ...overrides,
    });

    /** The SQL handed to $queryRaw on the given call. */
    const sentSql = (call = 0) => prismaMock.$queryRaw.mock.calls[call]?.[0] as Prisma.Sql;

    test("runs the parsed query and returns its rows", async () => {
      const rows = [row("a"), row("b")];
      prismaMock.$queryRaw.mockResolvedValue(rows);

      const result = await callerWithoutSession().card.searchAdvanced({ q: "bolt c:r" });

      expect(result).toStrictEqual({ items: rows, hasMore: false, warnings: [] });
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      const sql = sentSql();
      expect(sql.text).toContain('"name" ILIKE $1');
      expect(sql.text).toContain('ORDER BY "name" ASC');
      expect(sql.values).toStrictEqual(["%bolt%", '["R"]', 61, 0]);
    });

    test("says there's more when an extra row comes back, and drops it", async () => {
      const rows = Array.from({ length: 61 }, (_, i) => row(`card-${i}`));
      prismaMock.$queryRaw.mockResolvedValue(rows);

      const result = await callerWithoutSession().card.searchAdvanced({ q: "goblin" });

      expect(result.hasMore).toBe(true);
      expect(result.items).toHaveLength(60);
      expect(result.items[59]?.id).toBe("card-59");
    });

    test("passes sort and page through", async () => {
      prismaMock.$queryRaw.mockResolvedValue([]);

      await callerWithoutSession().card.searchAdvanced({ q: "t:goblin", sort: "mv", page: 3 });

      const sql = sentSql();
      expect(sql.text).toContain('ORDER BY "cmc" ASC NULLS LAST');
      expect(sql.values).toStrictEqual(["%goblin%", 61, 120]);
    });

    test("returns warnings for keywords it doesn't know", async () => {
      prismaMock.$queryRaw.mockResolvedValue([row("a")]);

      const result = await callerWithoutSession().card.searchAdvanced({ q: "bolt pow>3" });

      expect(result.warnings).toStrictEqual(['Unknown keyword "pow" was ignored.']);
      expect(result.items).toHaveLength(1);
    });

    test.each(["", "   ", "pow>3"])("doesn't query when %j has nothing to search for", async (q) => {
      const result = await callerWithoutSession().card.searchAdvanced({ q });

      expect(result.items).toStrictEqual([]);
      expect(result.hasMore).toBe(false);
      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
    });

    test("rejects queries over 500 characters", async () => {
      await expect(
        callerWithoutSession().card.searchAdvanced({ q: "a".repeat(501) }),
      ).rejects.toThrow();
      expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
    });

    test("rejects unknown sorts and bad pages", async () => {
      const caller = callerWithoutSession();
      await expect(
        // @ts-expect-error not a sort
        caller.card.searchAdvanced({ q: "bolt", sort: "price" }),
      ).rejects.toThrow();
      await expect(caller.card.searchAdvanced({ q: "bolt", page: 0 })).rejects.toThrow();
      await expect(caller.card.searchAdvanced({ q: "bolt", page: 1.5 })).rejects.toThrow();
    });
  });
});
