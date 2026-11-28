import prismaMock from "singleton";
import { TRPCError } from "@trpc/server";
import { type CardsOnDecks, type Deck } from "@prisma/client";
import { createInnerTRPCContext } from "../../trpc";
import { appRouter } from "../../root";

describe("deck page procedures", () => {
    const userId = "user123";
    const deckId = "deck456";
    const dateNow = new Date();
    let deck: Deck;

    const buildDeck = (overrides: Partial<Deck> = {}): Deck => ({
        id: deckId,
        name: "Atraxa Superfriends",
        format: "commander",
        description: null,
        userId,
        createdAt: dateNow,
        updatedAt: dateNow,
        deletedAt: null,
        ...overrides,
    });

    const buildEntry = (overrides: Partial<CardsOnDecks> = {}): CardsOnDecks => ({
        deckId,
        cardId: "bolt",
        count: 4,
        board: "main",
        createdAt: dateNow,
        updatedAt: dateNow,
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

    describe("recover", () => {
        test("clears deletedAt and returns the deck", async () => {
            const recovered = buildDeck();
            prismaMock.deck.update.mockResolvedValue(recovered);

            await expect(authedCaller().deck.recover({ deckId })).resolves.toStrictEqual(recovered);

            expect(prismaMock.deck.update).toHaveBeenCalledWith({ where: { id: deckId }, data: { deletedAt: null } });
        });

        test("doesn't touch someone else's deck", async () => {
            await expect(authedCaller("notowner").deck.recover({ deckId })).rejects.toStrictEqual(forbidden);
            expect(prismaMock.deck.update).not.toHaveBeenCalled();
        });
    });

    describe("destroy", () => {
        test("deletes a deleted deck for good and returns it", async () => {
            deck = buildDeck({ deletedAt: dateNow });
            prismaMock.deck.findUnique.mockResolvedValue(deck);
            prismaMock.deck.delete.mockResolvedValue(deck);

            await expect(authedCaller().deck.destroy({ deckId })).resolves.toStrictEqual(deck);

            expect(prismaMock.deck.delete).toHaveBeenCalledWith({ where: { id: deckId } });
        });

        test("won't destroy a deck that isn't deleted yet", async () => {
            await expect(authedCaller().deck.destroy({ deckId })).rejects.toStrictEqual(
                new TRPCError({ code: "BAD_REQUEST", message: "Delete the deck before removing it for good" })
            );
            expect(prismaMock.deck.delete).not.toHaveBeenCalled();
        });

        test("doesn't touch someone else's deck", async () => {
            await expect(authedCaller("notowner").deck.destroy({ deckId })).rejects.toStrictEqual(forbidden);
            expect(prismaMock.deck.delete).not.toHaveBeenCalled();
        });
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
                create: { deckId, cardId: "bolt", board: "side", count: 4 },
                update: { count: { increment: 4 } },
            });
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
                expect.objectContaining({ update: { count: { increment: 1 } } })
            );
        });

        test("a count bigger than the board holds moves what's there", async () => {
            prismaMock.cardsOnDecks.findUnique.mockResolvedValue(buildEntry({ count: 2 }));
            prismaMock.cardsOnDecks.upsert.mockResolvedValue(buildEntry({ board: "commander", count: 2 }));

            await authedCaller().deck.moveCard({ deckId, cardId: "bolt", from: "main", to: "commander", count: 9 });

            expect(prismaMock.cardsOnDecks.delete).toHaveBeenCalledWith({ where: key("main") });
            expect(prismaMock.cardsOnDecks.upsert).toHaveBeenCalledWith(
                expect.objectContaining({ create: { deckId, cardId: "bolt", board: "commander", count: 2 } })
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
