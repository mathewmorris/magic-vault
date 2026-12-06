/**
 * A card's rulings for Judge Call's Ask answers, the same way the card page
 * gets them: the synced CardRuling table first, Scryfall before the first
 * sync. Null when neither can say.
 */

import { rulingOracleIds, rulingsFromDb } from "~/server/rulings/cardRulings";
import { isScryfallFallbackEnabled, isScryfallId, scryfall, type ScryfallRuling } from "~/server/scryfall/client";

import type { AskCardRow } from "./findCards";

type Db = Parameters<typeof rulingsFromDb>[0];

export async function askRulings(
  db: Db,
  card: AskCardRow,
  { fallback = scryfall.getRulings }: { fallback?: (id: string) => ReturnType<typeof scryfall.getRulings> } = {},
): Promise<ScryfallRuling[] | null> {
  const stored = await rulingsFromDb(db, rulingOracleIds(card));
  if (stored) return stored;
  if (!isScryfallId(card.id) || !isScryfallFallbackEnabled()) return null;
  try {
    const outcome = await fallback(card.id);
    return outcome.status === "ok" ? outcome.rulings : null;
  } catch {
    return null;
  }
}
