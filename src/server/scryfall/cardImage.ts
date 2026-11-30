/**
 * A printing's card picture (Scryfall's "normal" JPEG, 488x680), for the AI
 * scanner to compare with the card in front of the camera when the card
 * pictures haven't been indexed (src/utils/recognition/orientation.ts).
 *
 * Only addresses stored on our own Card rows are fetched, and only from
 * Scryfall's image host, so this is no open proxy. Fetched on the server so
 * the browser only ever talks to us and can read the pixels.
 */

import { SCRYFALL_HEADERS } from "./client";

const IMAGE_HOST = "https://cards.scryfall.io/";
/** A normal JPEG is 60 to 150 KB; anything much bigger isn't one. */
const MAX_IMAGE_BYTES = 1024 * 1024;
const TIMEOUT_MS = 8_000;

/** Card ids are Scryfall UUIDs. */
export const CARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type ImageUris = { normal?: unknown } | null | undefined;
export type CardImageRow = { image_uris: unknown; card_faces: unknown };

/** The face's normal image address (a face of its own first, else the card's), or null. */
export function normalImageUrl(card: CardImageRow, face: number): string | null {
  const faces = Array.isArray(card.card_faces) ? (card.card_faces as { image_uris?: ImageUris }[]) : null;
  const own = faces?.[face]?.image_uris?.normal;
  const whole = (card.image_uris as ImageUris)?.normal;
  const url = typeof own === "string" ? own : typeof whole === "string" ? whole : null;
  return url?.startsWith(IMAGE_HOST) ? url : null;
}

export type CardImageResult =
  | { status: "ok"; bytes: ArrayBuffer; contentType: string }
  | { status: "not-found" }
  | { status: "error" };

export async function fetchCardImage(url: string, fetchImpl: typeof fetch = fetch): Promise<CardImageResult> {
  if (!url.startsWith(IMAGE_HOST)) return { status: "not-found" };
  try {
    const response = await fetchImpl(url, {
      headers: { "User-Agent": SCRYFALL_HEADERS["User-Agent"], Accept: "image/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return { status: "not-found" };
    if (!response.ok) return { status: "error" };
    const contentType = response.headers.get("Content-Type") ?? "";
    if (!/^image\/(jpeg|png|webp)$/.test(contentType.split(";")[0]!.trim())) return { status: "not-found" };
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return { status: "not-found" };
    return { status: "ok", bytes, contentType: contentType.split(";")[0]!.trim() };
  } catch {
    return { status: "error" };
  }
}
