import { type Prisma } from "@prisma/client";
import { smallImage } from "~/server/collectionImport";

/** The Card columns the collection page and collections list need. */
export const collectionCardSelect = {
  id: true,
  name: true,
  finishes: true,
  image_uris: true,
  card_faces: true,
  purchase_uris: true,
  mana_cost: true,
  type_line: true,
  color_identity: true,
  set: true,
  set_name: true,
  collector_number: true,
  rarity: true,
  artist: true,
  price: { select: { prices: true } },
} satisfies Prisma.CardSelect;

export type CollectionCardRow = Prisma.CardGetPayload<{ select: typeof collectionCardSelect }>;

type FaceFields = {
  image_uris?: { art_crop?: unknown } | null;
  mana_cost?: unknown;
  type_line?: unknown;
  artist?: unknown;
};

function frontFace(card: Pick<CollectionCardRow, "card_faces">): FaceFields | undefined {
  const faces = card.card_faces as FaceFields[] | null;
  return Array.isArray(faces) ? faces[0] : undefined;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

/**
 * Scryfall's art crop (the art with no frame), or the front face's for a
 * double-faced card. Shown on collection tiles with the artist credited.
 */
export function artCrop(card: Pick<CollectionCardRow, "image_uris" | "card_faces">): string | null {
  const images = card.image_uris as { art_crop?: unknown } | null;
  return text(images?.art_crop) ?? text(frontFace(card)?.image_uris?.art_crop);
}

const COLOR_ORDER = ["W", "U", "B", "R", "G"];

/** Color identity letters in WUBRG order; an empty list is colorless. */
export function colorIdentity(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return COLOR_ORDER.filter((color) => value.includes(color));
}

/**
 * What the collection page shows for one card: about 450 B instead of a
 * full ~3.6 KB Card row. Double-faced cards take the front face's cost,
 * type and artist, since Scryfall leaves those empty at the top level.
 */
export function collectionCardView(card: CollectionCardRow) {
  const face = frontFace(card);
  return {
    id: card.id,
    name: card.name,
    finishes: card.finishes,
    image: smallImage(card),
    art: artCrop(card),
    // Prices live in CardPrice.
    prices: card.price?.prices ?? null,
    manaCost: text(card.mana_cost) ?? text(face?.mana_cost),
    typeLine: text(card.type_line) ?? text(face?.type_line),
    colors: colorIdentity(card.color_identity),
    set: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    rarity: card.rarity,
    artist: text(card.artist) ?? text(face?.artist),
  };
}

export type CollectionCardView = ReturnType<typeof collectionCardView>;
