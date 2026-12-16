import prismaMock from "singleton";
import { type Deck } from "@prisma/client";

import { createInnerTRPCContext } from "../trpc";
import { appRouter } from "../root";
import { clearSynergyCaches } from "~/server/synergy/sources";

const userId = "user123";
const deckId = "deck456";

const buildDeck = (overrides: Partial<Deck> = {}): Deck => ({
  id: deckId,
  name: "Muldrotha Graveyard Value",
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

const caller = (id = userId) =>
  appRouter.createCaller({
    ...createInnerTRPCContext({ session: { user: { id, name: "Nova" }, expires: "1" } }),
    prisma: prismaMock,
  });

const spellbook = {
  count: 1,
  next: null,
  results: {
    included: [
      {
        id: "1-2",
        uses: [{ card: { name: "Muldrotha, the Gravetide" } }, { card: { name: "Saffi Eriksdotter" } }],
        produces: [{ feature: { name: "Infinite ETB" } }],
        popularity: 10,
      },
    ],
    almostIncluded: [
      {
        id: "3-4",
        uses: [{ card: { name: "Saffi Eriksdotter" } }, { card: { name: "Spore Frog" } }],
        produces: [{ feature: { name: "Fog every turn" } }],
        popularity: 5,
      },
    ],
  },
};

const edhrec = {
  container: {
    json_dict: {
      cardlists: [
        {
          tag: "highsynergycards",
          cardviews: [
            { name: "Spore Frog", synergy: 0.5, num_decks: 70, potential_decks: 100 },
            { name: "Saffi Eriksdotter", synergy: 0.4, num_decks: 50, potential_decks: 100 },
          ],
        },
      ],
    },
  },
};

const fetchMock = jest.fn();

beforeEach(() => {
  clearSynergyCaches();
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockImplementation((url: string) => {
    const body = url.includes("commanderspellbook") ? spellbook : edhrec;
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  prismaMock.deck.findUnique.mockResolvedValue(buildDeck());
  prismaMock.cardsOnDecks.findMany.mockResolvedValue([
    { cardId: "muldrotha", board: "commander" },
    { cardId: "saffi", board: "main" },
    { cardId: "bolt", board: "side" },
  ] as never);
  prismaMock.card.findMany.mockResolvedValue([
    { id: "muldrotha", name: "Muldrotha, the Gravetide" },
    { id: "saffi", name: "Saffi Eriksdotter" },
    { id: "bolt", name: "Lightning Bolt" },
  ] as never);
  prismaMock.$queryRaw.mockResolvedValue([
    { id: "frog", name: "Spore Frog", image_uris: { normal: "https://cards.scryfall.io/frog.jpg" }, card_faces: null, type_line: "Creature" },
  ] as never);
});

test("asks Commander Spellbook about the commander and main deck, not the sideboard", async () => {
  const result = await caller().deckSynergy.forDeck({ deckId });

  const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).includes("commanderspellbook")) as [string, RequestInit];
  expect(url).toBe("https://backend.commanderspellbook.com/find-my-combos");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toEqual({
    commanders: [{ card: "Muldrotha, the Gravetide", quantity: 1 }],
    main: [{ card: "Saffi Eriksdotter", quantity: 1 }],
  });

  expect(result.combos?.inDeck.map((c) => c.id)).toEqual(["1-2"]);
  expect(result.combos?.oneAway[0]).toMatchObject({ id: "3-4", missing: ["Spore Frog"] });
  // Saffi is already in the deck, so only the frog is a pick.
  expect(result.picks).toEqual([{ name: "Spore Frog", synergy: 0.5, inclusion: 0.7 }]);
  expect(result.picksSkipped).toBeNull();
  expect(result.edhrecUrl).toBe("https://edhrec.com/commanders/muldrotha-the-gravetide");
  expect(result.cards["spore frog"]).toEqual({
    id: "frog",
    name: "Spore Frog",
    image: "https://cards.scryfall.io/frog.jpg",
    typeLine: "Creature",
  });
  expect(fetchMock.mock.calls.some(([u]) => String(u) === "https://json.edhrec.com/pages/commanders/muldrotha-the-gravetide.json")).toBe(true);
});

test("asks each source once while the answer is fresh", async () => {
  await caller().deckSynergy.forDeck({ deckId, list: "a" });
  await caller().deckSynergy.forDeck({ deckId, list: "b" });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("a source that's down comes back as null instead of failing the page", async () => {
  fetchMock.mockImplementation(() => Promise.resolve(new Response("nope", { status: 503 })));
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  const result = await caller().deckSynergy.forDeck({ deckId });
  expect(result.combos).toBeNull();
  expect(result.picks).toBeNull();
  warn.mockRestore();
});

test("skips EDHREC for formats it doesn't cover and decks with no commander", async () => {
  prismaMock.deck.findUnique.mockResolvedValue(buildDeck({ format: "modern" }));
  const modern = await caller().deckSynergy.forDeck({ deckId });
  expect(modern.picksSkipped).toBe("format");
  expect(modern.edhrecUrl).toBeNull();

  prismaMock.deck.findUnique.mockResolvedValue(buildDeck());
  prismaMock.cardsOnDecks.findMany.mockResolvedValue([{ cardId: "saffi", board: "main" }] as never);
  const noCommander = await caller().deckSynergy.forDeck({ deckId });
  expect(noCommander.picksSkipped).toBe("no-commander");
  expect(fetchMock.mock.calls.some(([u]) => String(u).includes("edhrec"))).toBe(false);
});

test("someone else's deck is refused", async () => {
  await expect(caller("someone-else").deckSynergy.forDeck({ deckId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(fetchMock).not.toHaveBeenCalled();
});
