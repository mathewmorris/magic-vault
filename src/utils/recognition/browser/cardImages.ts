"use client";

/**
 * Each candidate printing's own card picture, embedded in the browser with
 * the same model as the camera's card, for comparing art when the card
 * pictures haven't been indexed on the server (see orientation.ts). Pictures
 * come from /api/card-image/{id}; each printing is fetched and embedded once
 * per page.
 */

import type { ScanCard } from "~/server/api/routers/scan";
import { CARD_HEIGHT, CARD_WIDTH } from "../model";
import type { RgbaImage } from "../preprocess";
import { releaseCanvas } from "./frame";

const cache = new Map<string, Promise<number[] | null>>();

/** A picture, drawn at the flattened card's size (the size the index embeds at). */
export async function loadCardPicture(url: string): Promise<RgbaImage | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement("canvas");
  try {
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, CARD_WIDTH, CARD_HEIGHT);
    const { data } = ctx.getImageData(0, 0, CARD_WIDTH, CARD_HEIGHT);
    return { data, width: CARD_WIDTH, height: CARD_HEIGHT };
  } finally {
    bitmap.close();
    releaseCanvas(canvas);
  }
}

/**
 * The printing's picture as an embedding, or null when it has no picture or
 * it didn't load (a later call tries again). `embed` must be the embedder
 * the camera's card goes through.
 */
export function cardPictureEmbedding(
  card: Pick<ScanCard, "id">,
  face: number,
  embed: (image: RgbaImage) => Promise<number[]>,
): Promise<number[] | null> {
  const key = `${card.id}:${face}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = loadCardPicture(`/api/card-image/${encodeURIComponent(card.id)}${face > 0 ? `?face=${face}` : ""}`)
    .then((image) => (image ? embed(image) : null))
    .catch((error: unknown) => {
      cache.delete(key);
      console.warn(`Card picture for ${card.id} didn't load`, error);
      return null;
    });
  cache.set(key, promise);
  return promise;
}
