type ImageUris = { small?: string; normal?: string; large?: string } | null | undefined;

/** The card columns needed to pick an image. */
export type CardImageSource = {
  image_uris: unknown;
  card_faces: unknown;
};

/**
 * Small card image URL. Double-faced cards (transform, modal DFC, etc.) have
 * no top-level image_uris on Scryfall, only one per face, so fall back to the
 * front face.
 */
export function smallImageUrl(card: CardImageSource): string | null {
  const images = card.image_uris as ImageUris;
  if (images?.small) return images.small;
  const faces = card.card_faces as { image_uris?: ImageUris }[] | null | undefined;
  return faces?.[0]?.image_uris?.small ?? null;
}

/**
 * Normal-size card image URL (488 x 680), with the same front-face fallback
 * as smallImageUrl.
 */
export function normalImageUrl(card: CardImageSource): string | null {
  const images = card.image_uris as ImageUris;
  if (images?.normal) return images.normal;
  const faces = card.card_faces as { image_uris?: ImageUris }[] | null | undefined;
  return faces?.[0]?.image_uris?.normal ?? null;
}

/**
 * Large card image URL (672 x 936 JPG), with the same front-face fallback as
 * smallImageUrl. Falls back to the normal image for older rows that only
 * kept some sizes. Only cards.scryfall.io URLs come back, since the link
 * preview image fetches it on the server.
 */
export function largeImageUrl(card: CardImageSource): string | null {
  const images = card.image_uris as ImageUris;
  const faces = card.card_faces as { image_uris?: ImageUris }[] | null | undefined;
  const front = Array.isArray(faces) ? faces[0]?.image_uris : undefined;
  const url = images?.large ?? front?.large ?? images?.normal ?? front?.normal ?? null;
  return url && isScryfallImage(url) ? url : null;
}

function isScryfallImage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && hostname === "cards.scryfall.io";
  } catch {
    return false;
  }
}
