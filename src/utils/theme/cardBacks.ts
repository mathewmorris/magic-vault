import type { ThemeId } from "./themes";

/**
 * Which card back each Late Shift look uses (Mat, Dec 20 2026): a Magic Vault
 * sleeve drawn for the look, or the real Magic back. Swapping which look gets
 * the real back is this one map; every look has a sleeve ready
 * (src/components/cardBacks/LookBacks.tsx).
 */
export const LOOK_BACK: Record<ThemeId, "sleeve" | "magic"> = {
  "open-late": "sleeve",
  phosphor: "sleeve",
  lamplight: "magic",
};

/** The standard Magic back, as Scryfall serves it (the card_back_id on every normal card). */
export const MAGIC_BACK_URL =
  "https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg";
