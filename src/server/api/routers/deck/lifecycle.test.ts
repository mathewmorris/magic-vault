import prismaMock from "singleton";
import { TRPCError } from "@trpc/server";
import { type CardsOnDecks, type Deck } from "@prisma/client";
import { createInnerTRPCContext } from "../../trpc";
import { buildCard } from "../../../testing/cardFixture";
import { appRouter } from "../../root";

describe("deck page procedures", () => {
    const userId = "user123";
    const deckId = "deck456";
    const dateNow = new Date();
    let deck: Deck;

    const buildDeck = (overrides: Partial<Deck> = {}): Deck => ({
        id: deckId,
        name: "Atraxa Superfriends",
        format: "modern",
        description: null,
        userId,
        createdAt: dateNow,
        updatedAt: dateNow,
        deletedAt: null,
        built: false,
        shareEnabled: false,
        ...overrides,
    });

    const buildEntry = (overrides: Partial<CardsOnDecks> = {}): CardsOnDecks => ({
        deckId,
        cardId: "bolt",
        count: 4,
        board: "main",
        finish: "nonfoil",
        createdAt: dateNow,
        updatedAt: dateNow,
        proxies: 0,
        ...overrides,
    });

    const authedCaller = (id: string = userId) => {
        const ctx = createInnerTRPCContext({ session: { user: { id, name: "John Doe" }, expires: "1" } });
        return appRouter.createCaller({ ...ctx, prisma: prismaMock });
    };

    const forbidden = new TRPCError({
        code: "FORBIDDEN",
        message: "You are not authorized to access this deck",
    });

    const key = (board: string) => ({ deckId_cardId_board: { deckId, cardId: "bolt", board } });

    beforeEach(() => {
        jest.clearAllMocks();
        deck = buildDeck();
        prismaMock.deck.findUnique.mockResolvedValue(deck);
        prismaMock.$transaction.mockImplementation((run) => run(prismaMock));
    });

    describe("moveCard", () => {
        test("moves every copy by default, adding to the target board", async () => {
            const moved = buildEntry({ board: "side", count: 5 });
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 4 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(moved);

            await expect(
                authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side" })
            ).resolves.toStrictEqual(moved);

            expect(prismaMock.cardsOnDecks.delete).toHaveBeenCalledWith({ where: key("main") });
            expect(prismaMock.cardsOnDecks.update).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith({
                where: key("side"),
                create: { deckId, cardId: "bolt", board: "side", count: 4, finish: "nonfoil", proxies: 0 },
                update: { count: { increment: 4 }, proxies: { increment: 0 } },
            });
        });

        test("refuses moving onto the sideboard of a format that has none", async () => {
            for (const format of ["commander", "brawl", "oathbreaker"]) {
                prismaMock.deck.findUnique.mockResolvedValue(buildDeck({ format }));

                await expect(
                    authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side" })
                ).rejects.toMatchObject({ code: "BAD_REQUEST" });
            }
            expect(prismaMock.cardsOnDecks.findUnique).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.upsert).not.toHaveBeenCalled();
        });

        test("refuses a second commander that doesn't pair, and moves nothing", async () => {
            const commander = (id: string) => buildCard({ id, name: id, type_line: "Legendary Creature", oracle_text: "Flying", card_faces: null });
            prismaMock.deck.findUnique.mockResolvedValue(buildDeck({ format: "commander" }));
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 1 }));
            prismaMock.cardsOnDecks.findMany.mockResolvedValue([buildEntry({ cardId: "atraxa", board: "commander", count: 1 })]);
            prismaMock.card.findMany.mockResolvedValue([commander("atraxa"), commander("bolt")]);

            await expect(
                authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "commander" })
            ).rejects.toMatchObject({ code: "BAD_REQUEST" });

            expect(prismaMock.cardsOnDecks.delete).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.update).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.upsert).not.toHaveBeenCalled();
        });

        test("still moves leftover sideboard cards into a Commander deck", async () => {
            prismaMock.deck.findUnique.mockResolvedValue(buildDeck({ format: "commander" }));
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ board: "side", count: 1 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ count: 1 }));

            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "side", to: "main" });

            expect(prismaMock.cardsOnDecks.delete).toHaveBeenCalledWith({ where: key("side") });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: key("main") }));
        });

        test("moves only some copies when a count is given", async () => {
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 4 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ board: "side", count: 1 }));

            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side", count: 1 });

            expect(prismaMock.cardsOnDecks.delete).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.update).toHaveBeenCalledWith({
                where: key("main"),
                data: { count: { decrement: 1 } },
            });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(
                expect.objectContaining({ update: { count: { increment: 1 }, proxies: { increment: 0 } } })
            );
        });

        test("a count bigger than the board holds moves what's there", async () => {
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 2 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ board: "commander", count: 2 }));

            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "commander", count: 9 });

            expect(prismaMock.cardsOnDecks.delete).toHaveBeenCalledWith({ where: key("main") });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(
                expect.objectContaining({ create: { deckId, cardId: "bolt", board: "commander", count: 2, finish: "nonfoil", proxies: 0 } })
            );
        });

        test("proxies go with the card when all of it moves, and stay put on a split", async () => {
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 2, proxies: 1 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ board: "side", count: 2, proxies: 1 }));

            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side" });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(
                expect.objectContaining({ update: { count: { increment: 2 }, proxies: { increment: 1 } } })
            );

            jest.clearAllMocks();
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 2, proxies: 1 }));
            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side", count: 1 });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(
                expect.objectContaining({ update: { count: { increment: 1 }, proxies: { increment: 0 } } })
            );
        });

        test("moving to the same board changes nothing", async () => {
            const source = buildEntry();
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(source);

            await expect(
                authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "main" })
            ).resolves.toStrictEqual(source);

            expect(prismaMock.cardsOnDecks.delete).not.toHaveBeenCalled();
            expect(prismaMock.cardsOnDecks.upsert).not.toHaveBeenCalled();
        });

        test("throws NOT_FOUND when the card isn't on that board", async () => {
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(null);

            await expect(
                authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "side", to: "main" })
            ).rejects.toStrictEqual(new TRPCError({ code: "NOT_FOUND", message: "That card isn't on that board" }));

            expect(prismaMock.cardsOnDecks.upsert).not.toHaveBeenCalled();
        });

        test("doesn't write to someone else's deck", async () => {
            await expect(
                authedCaller("notowner").deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "side" })
            ).rejects.toStrictEqual(forbidden);

            expect(prismaMock.$transaction).not.toHaveBeenCalled();
        });
    });

    describe("switchPrinting", () => {
        const printingKey = (cardId: string) => ({ deckId_cardId_board: { deckId, cardId, board: "main" } });
        const printings = (finishes: string[] = ["nonfoil", "foil"]) => [
            buildCard({ id: "bolt-m10", name: "Lightning Bolt", oracle_id: "bolt", finishes: ["nonfoil", "foil"] }),
            buildCard({ id: "bolt-a25", name: "Lightning Bolt", oracle_id: "bolt", finishes }),
        ];

        test("moves the entry to the printing you own, keeping count, proxies, finish and place", async () => {
            // Arrange
            const placed = new Date("2026-12-01T00:00:00Z");
            prismaMock.card.findMany.mockResolvedValue(printings());
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(
                buildEntry({ cardId: "bolt-m10", count: 3, proxies: 1, finish: "foil", createdAt: placed })
            );
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ cardId: "bolt-a25", count: 3 }));

            // Act
            await authedCaller().deck.switchPrinting({ deckId, fromCardId: "bolt-m10", toCardId: "bolt-a25" });

            // Assert
            expect(prismaMock.cardsOnDecks.delete).toHaveBeenCalledWith({ where: printingKey("bolt-m10") });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith({
                where: printingKey("bolt-a25"),
                create: {
                    deckId,
                    cardId: "bolt-a25",
                    board: "main",
                    count: 3,
                    proxies: 1,
                    finish: "foil",
                    createdAt: placed,
                },
                update: { count: { increment: 3 }, proxies: { increment: 1 } },
            });
        });

        test("drops a finish the new printing doesn't come in", async () => {
            prismaMock.card.findMany.mockResolvedValue(printings(["nonfoil"]));
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ cardId: "bolt-m10", finish: "foil" }));

            await authedCaller().deck.switchPrinting({ deckId, fromCardId: "bolt-m10", toCardId: "bolt-a25" });

            expect(prismaMock.cardsOnDecks.upsert.mock.calls[0]?.[0].create.finish).toBe("nonfoil");
        });

        test("refuses a different card", async () => {
            prismaMock.card.findMany.mockResolvedValue([
                buildCard({ id: "bolt-m10", oracle_id: "bolt" }),
                buildCard({ id: "ring", oracle_id: "sol" }),
            ]);

            await expect(
                authedCaller().deck.switchPrinting({ deckId, fromCardId: "bolt-m10", toCardId: "ring" })
            ).rejects.toMatchObject({ code: "BAD_REQUEST" });
            expect(prismaMock.cardsOnDecks.delete).not.toHaveBeenCalled();
        });

        test("throws FORBIDDEN for someone else's deck", async () => {
            prismaMock.deck.findUnique.mockResolvedValue(buildDeck({ userId: "someone-else" }));

            await expect(
                authedCaller().deck.switchPrinting({ deckId, fromCardId: "bolt-m10", toCardId: "bolt-a25" })
            ).rejects.toStrictEqual(forbidden);
            expect(prismaMock.cardsOnDecks.delete).not.toHaveBeenCalled();
        });
    });

    describe("setDescription", () => {
        test("saves trimmed notes", async () => {
            prismaMock.deck.update.mockResolvedValue(buildDeck({ description: "Go wide" }));

            await authedCaller().deck.setDescription({ id: deckId, description: "  Go wide  " });

            expect(prismaMock.deck.update).toHaveBeenCalledWith({ where: { id: deckId }, data: { description: "Go wide" } });
        });

        test("blank notes are stored as none", async () => {
            prismaMock.deck.update.mockResolvedValue(buildDeck());

            await authedCaller().deck.setDescription({ id: deckId, description: "   " });

            expect(prismaMock.deck.update).toHaveBeenCalledWith({ where: { id: deckId }, data: { description: null } });
        });

        test("rejects notes over 1000 characters", async () => {
            await expect(
                authedCaller().deck.setDescription({ id: deckId, description: "x".repeat(1001) })
            ).rejects.toBeInstanceOf(TRPCError);

            expect(prismaMock.deck.update).not.toHaveBeenCalled();
        });

        test("doesn't write to someone else's deck", async () => {
            await expect(
                authedCaller("notowner").deck.setDescription({ id: deckId, description: "Mine now" })
            ).rejects.toStrictEqual(forbidden);

            expect(prismaMock.deck.update).not.toHaveBeenCalled();
        });
    });
});
