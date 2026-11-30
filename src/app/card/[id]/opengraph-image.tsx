import { prisma } from "~/server/db";
import {
  PREVIEW_CONTENT_TYPE,
  PREVIEW_SIZE,
  cardPreviewImage,
  sitePreviewImage,
} from "~/server/linkPreview/previewImage";
import { largeImageUrl } from "~/utils/cardImage";

// The link preview for a card page: the card itself, with its name, type
// and set. twitter-image.tsx in this folder serves the same picture.
export const alt = "A Magic: The Gathering card on Magic Vault";
export const size = PREVIEW_SIZE;
export const contentType = PREVIEW_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await prisma.card.findUnique({
    where: { id },
    select: { name: true, type_line: true, set_name: true, image_uris: true, card_faces: true },
  });
  if (!card) return sitePreviewImage();

  return cardPreviewImage({
    name: card.name,
    typeLine: card.type_line,
    setName: card.set_name,
    imageUrl: largeImageUrl(card),
  });
}
