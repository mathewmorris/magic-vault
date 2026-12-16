import { isDeckShared, verifyDeckReadAccess } from "./verifyDeckReadAccess";
import { TRPCError } from "@trpc/server";
import { type Deck } from "@prisma/client";
import prismaMock from "singleton";

describe("verifyDeckReadAccess", () => {
  const userId = "user123";
  const deckId = "deck456";
  const flag = "NEXT_PUBLIC_FEATURE_DECK_SHARING";
  const buildDeck = (overrides: Partial<Deck> = {}): Deck => ({
    id: deckId,
    name: "Deck",
    format: "commander",
    description: null,
    userId,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    built: false,
    shareEnabled: false,
    ...overrides,
  });
  const forbidden = new TRPCError({ code: "FORBIDDEN", message: "You are not authorized to access this deck" });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env[flag] = "on";
  });

  afterEach(() => {
    delete process.env[flag];
  });

  test("the owner always gets in", async () => {
    const deck = buildDeck();
    prismaMock.deck.findUnique.mockResolvedValue(deck);

    await expect(verifyDeckReadAccess(prismaMock, userId, deckId)).resolves.toStrictEqual({ deck, isOwner: true });
  });

  test("someone else gets in to a shared deck, as a visitor", async () => {
    const deck = buildDeck({ shareEnabled: true });
    prismaMock.deck.findUnique.mockResolvedValue(deck);

    await expect(verifyDeckReadAccess(prismaMock, "friend", deckId)).resolves.toStrictEqual({ deck, isOwner: false });
  });

  test("someone else is kept out of a deck that isn't shared", async () => {
    prismaMock.deck.findUnique.mockResolvedValue(buildDeck());

    await expect(verifyDeckReadAccess(prismaMock, "friend", deckId)).rejects.toStrictEqual(forbidden);
  });

  test("a missing deck is not found", async () => {
    prismaMock.deck.findUnique.mockResolvedValue(null);

    await expect(verifyDeckReadAccess(prismaMock, userId, deckId)).rejects.toStrictEqual(
      new TRPCError({ code: "NOT_FOUND", message: "Deck not found" })
    );
  });

  test("a deck only counts as shared when it's switched on, not deleted, and the flag is on", () => {
    expect(isDeckShared(buildDeck({ shareEnabled: true }))).toBe(true);
    expect(isDeckShared(buildDeck({ shareEnabled: false }))).toBe(false);
    expect(isDeckShared(buildDeck({ shareEnabled: true, deletedAt: new Date() }))).toBe(false);

    process.env[flag] = "off";
    expect(isDeckShared(buildDeck({ shareEnabled: true }))).toBe(false);
  });
});
