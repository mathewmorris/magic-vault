import { NextResponse } from "next/server";

import { prisma } from "~/server/db";
import { CARD_ID, fetchCardImage, normalImageUrl } from "~/server/scryfall/cardImage";
import { isFeatureEnabled } from "~/utils/featureFlags";

/**
 * A printing's card picture for the AI scanner, so it can compare art before
 * the card pictures are indexed. See src/server/scryfall/cardImage.ts.
 * `?face=1` is a double-faced card's back.
 */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const notFound = () =>
    new NextResponse("Not Found", { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });
  if (!isFeatureEnabled("aiScan")) return notFound();
  const { id } = await context.params;
  if (!CARD_ID.test(id)) return notFound();
  const face = Number(new URL(req.url).searchParams.get("face") ?? "0");
  if (!Number.isInteger(face) || face < 0 || face > 3) return notFound();

  const card = await prisma.card.findUnique({ where: { id }, select: { image_uris: true, card_faces: true } });
  const url = card ? normalImageUrl(card, face) : null;
  if (!url) return notFound();
  const result = await fetchCardImage(url);
  if (result.status !== "ok") {
    return result.status === "not-found"
      ? notFound()
      : new NextResponse("Scryfall didn't answer", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return new NextResponse(result.bytes, {
    headers: {
      "Content-Type": result.contentType,
      // A printing's picture almost never changes.
      "Cache-Control": "public, max-age=604800, s-maxage=2592000",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
