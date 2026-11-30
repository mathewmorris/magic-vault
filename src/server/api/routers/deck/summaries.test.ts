import { type DeckSummaryCard, summarizeDeck } from "./summaries";

const buildCard = (overrides: Partial<DeckSummaryCard> = {}): DeckSummaryCard => ({
  id: "card-1",
  name: "Grizzly Bears",
  oracle_id: null,
  image_uris: { art_crop: "https://cards.scryfall.io/art_crop/bears.jpg" },
  card_faces: null,
  color_identity: ["G"],
  type_line: "Creature",
  oracle_text: null,
  legalities: { commander: "legal", modern: "legal" },
  finishes: ["nonfoil", "foil"],
  artist: "Jeff A. Menges",
  price: { prices: { usd: "0.25", usd_foil: "2.00" } },
  ...overrides,
});

const cardsById = (cards: DeckSummaryCard[]) => new Map(cards.map((card) => [card.id, card]));

describe("summarizeDeck", () => {
  test("counts main and commander copies, not the sideboard", () => {
    const cards = cardsById([buildCard({ id: "a" }), buildCard({ id: "b", name: "Shock" })]);

    const summary = summarizeDeck(
      "modern",
      [
        { cardId: "a", count: 4, board: "main" },
        { cardId: "b", count: 3, board: "side" },
      ],
      cards,
    );

    expect(summary.cardCount).toBe(4);
  });

  test("values each card at its non-foil price and counts cards without one", () => {
    const cards = cardsById([
      buildCard({ id: "a" }),
      buildCard({ id: "b", name: "Foil only", finishes: ["foil"], price: { prices: { usd: null, usd_foil: "1.50" } } }),
      buildCard({ id: "c", name: "No price", price: null }),
    ]);

    const summary = summarizeDeck(
      "modern",
      [
        { cardId: "a", count: 4, board: "main" },
        { cardId: "b", count: 2, board: "main" },
        { cardId: "c", count: 1, board: "main" },
      ],
      cards,
    );

    expect(summary.totalCents).toBe(4 * 25 + 2 * 150);
    expect(summary.unpriced).toBe(1);
  });

  test("unions color identity in WUBRG order", () => {
    const cards = cardsById([
      buildCard({ id: "a", color_identity: ["G", "W"] }),
      buildCard({ id: "b", name: "Bolt", color_identity: ["R"] }),
    ]);

    const summary = summarizeDeck(
      "modern",
      [
        { cardId: "a", count: 1, board: "main" },
        { cardId: "b", count: 1, board: "main" },
      ],
      cards,
    );

    expect(summary.colors).toEqual(["W", "R", "G"]);
  });

  test("uses the commander's art for the cover", () => {
    const cards = cardsById([
      buildCard({ id: "pricey", name: "Pricey", price: { prices: { usd: "90.00" } } }),
      buildCard({
        id: "cmdr",
        name: "Atraxa, Praetors' Voice",
        artist: null,
        image_uris: null,
        card_faces: [{ artist: "Victor Adame Minguez", image_uris: { art_crop: "https://cards.scryfall.io/art_crop/atraxa.jpg" } }],
      }),
    ]);

    const summary = summarizeDeck(
      "commander",
      [
        { cardId: "pricey", count: 1, board: "main" },
        { cardId: "cmdr", count: 1, board: "commander" },
      ],
      cards,
    );

    expect(summary.cover).toEqual({
      art: "https://cards.scryfall.io/art_crop/atraxa.jpg",
      name: "Atraxa, Praetors' Voice",
      artist: "Victor Adame Minguez",
    });
  });

  test("without a commander, uses the priciest main deck card's art", () => {
    const cards = cardsById([
      buildCard({ id: "cheap", name: "Cheap" }),
      buildCard({ id: "pricey", name: "Pricey", image_uris: { art_crop: "https://x/pricey.jpg" }, price: { prices: { usd: "9.00" } } }),
    ]);

    const summary = summarizeDeck(
      "modern",
      [
        { cardId: "cheap", count: 4, board: "main" },
        { cardId: "pricey", count: 1, board: "main" },
      ],
      cards,
    );

    expect(summary.cover?.name).toBe("Pricey");
  });

  test("counts legality problems and skips cards that no longer exist", () => {
    const cards = cardsById([buildCard({ id: "a" })]);

    const summary = summarizeDeck(
      "modern",
      [
        { cardId: "a", count: 60, board: "main" },
        { cardId: "gone", count: 4, board: "main" },
      ],
      cards,
    );

    // 60 Grizzly Bears: too many copies, nothing else.
    expect(summary.cardCount).toBe(60);
    expect(summary.problemCount).toBe(1);
  });

  test("an empty deck has no cover, value or colors", () => {
    const summary = summarizeDeck("commander", [], new Map());

    expect(summary).toMatchObject({ cardCount: 0, totalCents: 0, unpriced: 0, colors: [], cover: null });
    expect(summary.problemCount).toBeGreaterThan(0);
  });
});
