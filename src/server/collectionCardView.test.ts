import { type Card } from "@prisma/client";
import { buildCard } from "~/server/testing/cardFixture";
import { artCrop, collectionCardView, colorIdentity } from "./collectionCardView";

const row = (overrides: Partial<Card> = {}, prices: unknown = null) =>
  ({ ...buildCard(overrides), price: prices === null ? null : { prices } }) as Parameters<typeof collectionCardView>[0];

describe("colorIdentity", () => {
  test("keeps WUBRG order and drops anything else", () => {
    expect(colorIdentity(["G", "W", "X", "U"])).toStrictEqual(["W", "U", "G"]);
  });

  test("anything that isn't a list is colorless", () => {
    expect(colorIdentity(null)).toStrictEqual([]);
    expect(colorIdentity("R")).toStrictEqual([]);
  });
});

describe("artCrop", () => {
  test("uses the card's own art crop", () => {
    expect(artCrop(row({ image_uris: { art_crop: "https://a/art.jpg" } }))).toBe("https://a/art.jpg");
  });

  test("falls back to the front face of a double-faced card", () => {
    expect(
      artCrop(row({ card_faces: [{ image_uris: { art_crop: "https://a/front.jpg" } }, { image_uris: { art_crop: "https://a/back.jpg" } }] })),
    ).toBe("https://a/front.jpg");
  });

  test("is null when there's no art", () => {
    expect(artCrop(row())).toBeNull();
  });
});

describe("collectionCardView", () => {
  test("picks out what a collection tile shows", () => {
    const view = collectionCardView(
      row(
        {
          id: "bolt",
          name: "Lightning Bolt",
          finishes: ["nonfoil", "foil"],
          image_uris: { small: "https://a/small.jpg", art_crop: "https://a/art.jpg" },
          mana_cost: "{R}",
          type_line: "Instant",
          color_identity: ["R"],
          set: "2ed",
          set_name: "Unlimited Edition",
          collector_number: "162",
          rarity: "common",
          artist: "Christopher Rush",
          oracle_text: "Not sent",
        },
        { usd: "1.00" },
      ),
    );

    expect(view).toStrictEqual({
      id: "bolt",
      name: "Lightning Bolt",
      finishes: ["nonfoil", "foil"],
      image: "https://a/small.jpg",
      art: "https://a/art.jpg",
      prices: { usd: "1.00" },
      manaCost: "{R}",
      typeLine: "Instant",
      colors: ["R"],
      set: "2ed",
      setName: "Unlimited Edition",
      collectorNumber: "162",
      rarity: "common",
      artist: "Christopher Rush",
    });
  });

  test("takes cost, type and artist from the front face when the card has none", () => {
    const view = collectionCardView(
      row({
        mana_cost: "",
        card_faces: [
          { mana_cost: "{U}", type_line: "Creature — Human Wizard", artist: "Nils Hamm" },
          { mana_cost: "", type_line: "Creature — Human Insect", artist: "Nils Hamm" },
        ],
      }),
    );

    expect(view.manaCost).toBe("{U}");
    expect(view.typeLine).toBe("Creature — Human Wizard");
    expect(view.artist).toBe("Nils Hamm");
  });
});
