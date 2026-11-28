// Same picture as the Open Graph preview. Next reads these exports from the
// file itself, so they're repeated here rather than re-exported.
import Image from "./opengraph-image";
import { PREVIEW_CONTENT_TYPE, PREVIEW_SIZE } from "~/server/linkPreview/previewImage";

export const alt = "A Magic: The Gathering card on Magic Vault";
export const size = PREVIEW_SIZE;
export const contentType = PREVIEW_CONTENT_TYPE;

export default Image;
