import { PREVIEW_CONTENT_TYPE, PREVIEW_SIZE, sitePreviewImage } from "~/server/linkPreview/previewImage";

// The default link preview for every page that doesn't have its own (card
// pages do). twitter-image.tsx serves the same picture.
export const alt = "Magic Vault";
export const size = PREVIEW_SIZE;
export const contentType = PREVIEW_CONTENT_TYPE;

export default function Image() {
  return sitePreviewImage();
}
