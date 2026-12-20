import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
    createTRPCRouter,
    publicProcedure,
} from "~/server/api/trpc";
import { affiliateConfig } from "~/server/affiliate";
import { buildCardSearch, type CardSearchRow } from "~/server/search/buildCardSearch";
import {
    buildHistorySearch,
    buildNameSearch,
    buildSuggestSearch,
    setReadings,
    type AddQuery,
    type NameRow,
    type SuggestRow,
} from "~/server/search/addSearch";
import { cacheScryfallCards } from "~/server/scryfall/cacheCards";
import {
    isScryfallFallbackEnabled,
    isScryfallId,
    scryfall,
    type RulingsOutcome,
    type ScryfallRuling,
} from "~/server/scryfall/client";
import { rulingOracleIds, rulingsFromDb } from "~/server/rulings/cardRulings";
import { ownedProcedures } from "~/server/api/routers/card/owned";
import { copiesByPrintingProcedures } from "~/server/api/routers/card/copiesByPrinting";
import { buyLinks } from "~/utils/buyLinks";
import { isoDay, type PriceHistoryRow } from "~/utils/price";

/** How many other printings the card page lists. */
export const PRINTINGS_LIMIT = 60;

/** How far back the card page's price chart goes, in stored price changes. */
export const PRICE_HISTORY_LIMIT = 400;

/** Card names per page in the add panels' first step. */
export const ADD_NAMES_PAGE = 20;
/** Names from a set-code reading ("swiftfoot cma") shown above the rest. */
const ADD_SET_NAMES = 10;

/** Most names from your own collections and decks at the top of the forgiving search. */
const ADD_HISTORY_NAMES = 5;
/** Printings per page in the add panels' second step. */
export const ADD_PRINTINGS_PAGE = 30;

/** The columns an add-panel row reads. */
const addRowSelect = {
    id: true,
    name: true,
    set: true,
    set_name: true,
    collector_number: true,
    rarity: true,
    released_at: true,
    image_uris: true,
    card_faces: true,
    // So the collection's add panel can offer "+ Foil" (issue 182).
    finishes: true,
} as const;

/** The columns the card page's printings list reads. */
export const printingSelect = {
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
} as const;
import { parseQuery } from "~/utils/search/parseQuery";
import {
    MAX_QUERY_LENGTH,
    MAX_SEARCH_PAGE,
    SEARCH_PAGE_SIZE,
    SEARCH_SORTS,
} from "~/utils/search/searchOptions";

export const cardRouter = createTRPCRouter({
    ...ownedProcedures,
    ...copiesByPrintingProcedures,
    byId: publicProcedure
        .meta({ description: "One card with its other printings, for the card page." })
        .input(z.object({ id: z.string().min(1) }))
        .query(async ({ ctx, input }) => {
            const card = await ctx.prisma.card.findUnique({
                where: { id: input.id },
                include: { price: { select: { prices: true } } },
            });
            if (!card) {
                throw new TRPCError({ code: "NOT_FOUND", message: "Card not found" });
            }

            // Rows synced before oracle_id existed can't be matched up, so
            // they just show no other printings.
            const found = card.oracle_id
                ? await ctx.prisma.card.findMany({
                    where: { oracle_id: card.oracle_id, id: { not: card.id } },
                    select: printingSelect,
                    orderBy: [{ released_at: { sort: "desc", nulls: "last" } }, { id: "asc" }],
                    take: PRINTINGS_LIMIT + 1, // one extra tells us there are more
                })
                : [];

            // Newest first; only cards someone owns have any (see
            // scryfall-data-broker/price_history.py).
            const history = await ctx.prisma.cardPriceHistory.findMany({
                where: { cardId: card.id },
                select: { day: true, usd: true, usdFoil: true, usdEtched: true },
                orderBy: { day: "desc" },
                take: PRICE_HISTORY_LIMIT,
            });
            const priceHistory: PriceHistoryRow[] = history
                .reverse()
                .map((row) => ({ ...row, day: isoDay(row.day) }));

            return {
                ...card,
                priceHistory,
                printings: found.slice(0, PRINTINGS_LIMIT),
                hasMorePrintings: found.length > PRINTINGS_LIMIT,
                buyLinks: buyLinks(card, affiliateConfig()),
            };
        }),
    rulings: publicProcedure
        .meta({ description: "A card's rulings: from the synced CardRuling table, or Scryfall before the first sync." })
        .input(z.object({ id: z.string().max(64) }))
        .query(async ({ ctx, input }): Promise<ScryfallRuling[]> => {
            const card = await ctx.prisma.card.findUnique({
                where: { id: input.id },
                select: { oracle_id: true, card_faces: true },
            });
            if (card) {
                const stored = await rulingsFromDb(ctx.prisma, rulingOracleIds(card));
                if (stored) return stored;
            }

            if (!isScryfallId(input.id) || !isScryfallFallbackEnabled()) return [];

            let outcome: RulingsOutcome;
            try {
                outcome = await scryfall.getRulings(input.id);
            } catch (err) {
                console.error("Scryfall rulings fetch failed", err);
                outcome = { status: "error", message: "request failed" };
            }
            if (outcome.status === "ok") return outcome.rulings;
            if (outcome.status === "skipped") return [];
            if (outcome.status === "error") {
                console.warn("Scryfall rulings fetch failed:", outcome.message);
            }
            // Not "no rulings": the page says it couldn't load them and offers a retry.
            throw new TRPCError({
                code: outcome.status === "rate_limited" ? "TOO_MANY_REQUESTS" : "INTERNAL_SERVER_ERROR",
                message: "Couldn't load rulings right now",
            });
        }),
    search: publicProcedure
        .meta({ description: "Searching for card based on name alone.", })
        .input(
            z.object({
                name: z.string().min(1).describe('The name you are looking for.'),
                limit: z.number().min(1).max(100).nullish(),
                cursor: z.string().nullish(),
            }),
        )
        .query(async (opts) => {
            const { input, ctx } = opts;

            const limit = input.limit ?? 50;
            const { cursor, name } = input;
            const findLocal = () => ctx.prisma.card.findMany({
                take: limit + 1, // get an extra item at the end which we'll use as next cursor
                where: {
                    name: {
                        contains: name,
                        mode: 'insensitive',
                    },
                },
                cursor: cursor ? { id: cursor } : undefined,
                orderBy: {
                    id: 'asc',
                },
                // Only what the search results and the scanner show. A full
                // Card row is ~3.8 KB, and this returns up to 101 of them.
                select: { id: true, name: true, image_uris: true, card_faces: true },
            });
            let items = await findLocal();

            // Read-through cache: a first-page miss may be a card newer than
            // our last bulk sync, so ask Scryfall, store what it finds, and
            // read again so ordering and paging stay the same.
            if (items.length === 0 && !cursor && isScryfallFallbackEnabled()) {
                const outcome = await scryfall.searchByName(name);
                if (outcome.status === "ok") {
                    try {
                        const added = await cacheScryfallCards(ctx.prisma, outcome.cards);
                        if (added > 0) items = await findLocal();
                    } catch (err) {
                        console.error("Caching Scryfall cards failed", err);
                    }
                } else if (outcome.status === "error") {
                    console.warn("Scryfall search fallback failed:", outcome.message);
                }
            }
            let nextCursor: typeof cursor | undefined = undefined;
            if (items.length > limit) {
                const nextItem = items.pop();
                nextCursor = nextItem!.id;
            }
            return {
                items,
                nextCursor,
            };
        }),
    addNames: publicProcedure
        .meta({ description: "Card names for the add panels, one row per name, closest match first. Understands set codes and collector numbers (\"swiftfoot cma\", \"cma 233\")." })
        .input(
            z.object({
                q: z.string().trim().min(2).max(200),
                cursor: z.number().int().min(0).max(2000).nullish(),
                // The forgiving search (addSuggest flag, Mat Dec 19): names
                // spelled a bit off, your own cards first, and in a deck the
                // cards legal in its format before the rest.
                suggest: z.boolean().optional(),
                format: z.string().max(40).optional(),
            }),
        )
        .query(async ({ ctx, input }) => {
            const { q } = input;
            const offset = input.cursor ?? 0;
            const suggest = input.suggest === true;
            const plainSearch = () =>
                ctx.prisma.$queryRaw<(NameRow & Partial<SuggestRow>)[]>(
                    suggest
                        ? buildSuggestSearch(q, { limit: ADD_NAMES_PAGE + 1, offset, format: input.format })
                        : buildNameSearch({ name: q }, { limit: ADD_NAMES_PAGE + 1, offset }),
                );
            let plain = await plainSearch();

            // Names from your own collections and decks, first on the first
            // page and left out of every page after.
            const userId = ctx.session?.user?.id;
            const history: SuggestRow[] =
                suggest && userId
                    ? await ctx.prisma.$queryRaw<SuggestRow[]>(
                          buildHistorySearch(userId, q, { limit: ADD_HISTORY_NAMES, format: input.format }),
                      )
                    : [];
            const historyNames = new Set(history.map((row) => row.name));

            // "swiftfoot cma" or "cma 233": names from that set go near the
            // top, and picking one opens just that set's printings.
            let fromSet: { row: NameRow; query: AddQuery }[] = [];
            if (offset === 0) {
                const readings = setReadings(q);
                if (readings.length > 0) {
                    const codes = [...new Set(readings.map((reading) => reading.set!))];
                    const known = await ctx.prisma.card.findMany({
                        where: { set: { in: codes } },
                        select: { set: true },
                        distinct: ["set"],
                    });
                    const reading = readings.find((r) => known.some((k) => k.set === r.set));
                    if (reading) {
                        const rows = await ctx.prisma.$queryRaw<NameRow[]>(
                            buildNameSearch(reading, { limit: ADD_SET_NAMES, offset: 0 }),
                        );
                        fromSet = rows.map((row) => ({ row, query: reading }));
                    }
                }
            }

            // Read-through cache, as in search: a miss may be a card newer than
            // the last bulk sync.
            if (offset === 0 && plain.length === 0 && fromSet.length === 0 && isScryfallFallbackEnabled()) {
                const outcome = await scryfall.searchByName(q);
                if (outcome.status === "ok") {
                    try {
                        const added = await cacheScryfallCards(ctx.prisma, outcome.cards);
                        if (added > 0) plain = await plainSearch();
                    } catch (err) {
                        console.error("Caching Scryfall cards failed", err);
                    }
                } else if (outcome.status === "error") {
                    console.warn("Scryfall name search fallback failed:", outcome.message);
                }
            }

            const hasMore = plain.length > ADD_NAMES_PAGE;
            plain = plain.slice(0, ADD_NAMES_PAGE);
            const typed = q.toLowerCase();
            const exact = plain.filter((row) => row.name.toLowerCase() === typed);
            const rest = plain.filter((row) => row.name.toLowerCase() !== typed && !historyNames.has(row.name));
            const mine = offset === 0 ? history.filter((row) => row.name.toLowerCase() !== typed) : [];
            const exactNames = new Set(exact.map((row) => row.name));
            // Your own names first (Mat: "history matches first, then others"),
            // the exact name leading each group.
            const ordered: { row: NameRow & Partial<SuggestRow>; query: AddQuery | undefined; yours?: boolean }[] = [
                ...exact.filter((row) => historyNames.has(row.name)).map((row) => ({ row, query: undefined, yours: true })),
                ...mine.filter((row) => !exactNames.has(row.name)).map((row) => ({ row, query: undefined, yours: true })),
                ...exact.filter((row) => !historyNames.has(row.name)).map((row) => ({ row, query: undefined })),
                ...fromSet,
                ...rest.map((row) => ({ row, query: undefined })),
            ];

            const cards = await ctx.prisma.card.findMany({
                where: { id: { in: ordered.map(({ row }) => row.id) } },
                select: addRowSelect,
            });
            const byId = new Map(cards.map((card) => [card.id, card]));
            return {
                items: ordered.flatMap(({ row, query, yours }) => {
                    const card = byId.get(row.id);
                    if (!card) return [];
                    return [{
                        key: query ? `${row.name}|${query.set}|${query.number ?? ""}` : row.name,
                        name: row.name,
                        printings: Number(row.printings),
                        set: query?.set ?? null,
                        number: query?.number ?? null,
                        card,
                        /** In your own collections or decks (forgiving search only). */
                        yours: yours === true,
                        /** Legal in the deck's format; null when not asked or not known. */
                        legal: row.legal ?? null,
                    }];
                }),
                nextCursor: hasMore ? offset + ADD_NAMES_PAGE : null,
            };
        }),
    printings: publicProcedure
        .meta({ description: "Every printing of one card name, newest first, for the add panels." })
        .input(
            z.object({
                name: z.string().min(1).max(200),
                set: z.string().max(10).nullish(),
                number: z.string().max(12).nullish(),
                cursor: z.number().int().min(0).max(5000).nullish(),
            }),
        )
        .query(async ({ ctx, input }) => {
            const offset = input.cursor ?? 0;
            const rows = await ctx.prisma.card.findMany({
                where: {
                    name: input.name,
                    ...(input.set ? { set: input.set } : {}),
                    ...(input.number ? { collector_number: { equals: input.number, mode: "insensitive" as const } } : {}),
                },
                select: addRowSelect,
                orderBy: [{ released_at: { sort: "desc", nulls: "last" } }, { set: "asc" }, { collector_number: "asc" }, { id: "asc" }],
                skip: offset,
                take: ADD_PRINTINGS_PAGE + 1,
            });
            const hasMore = rows.length > ADD_PRINTINGS_PAGE;
            return {
                items: rows.slice(0, ADD_PRINTINGS_PAGE),
                nextCursor: hasMore ? offset + ADD_PRINTINGS_PAGE : null,
            };
        }),
    searchAdvanced: publicProcedure
        .meta({ description: "Scryfall-style card search (c:, t:, o:, mv:, r:, s:, f: and more), one result per card." })
        .input(
            z.object({
                q: z.string().max(MAX_QUERY_LENGTH).describe('The search, e.g. goblin c:r mv<=2'),
                sort: z.enum(SEARCH_SORTS).default("name"),
                page: z.number().int().min(1).max(MAX_SEARCH_PAGE).default(1),
            }),
        )
        .query(async ({ ctx, input }): Promise<{ items: CardSearchRow[]; hasMore: boolean; warnings: string[] }> => {
            const { terms, warnings } = parseQuery(input.q);
            // Nothing to search for: don't list the whole table.
            if (terms.length === 0) return { items: [], hasMore: false, warnings };

            const rows = await ctx.prisma.$queryRaw<CardSearchRow[]>(
                buildCardSearch(terms, { sort: input.sort, page: input.page, pageSize: SEARCH_PAGE_SIZE }),
            );
            return {
                items: rows.slice(0, SEARCH_PAGE_SIZE),
                hasMore: rows.length > SEARCH_PAGE_SIZE,
                warnings,
            };
        }),
});

