import { type PrismaClient } from "@prisma/client";

import { readRulings, type ScryfallRuling } from "~/server/scryfall/client";

/** SyncState row the broker writes once a full rulings sync has finished. */
export const RULINGS_SYNC_NAME = "rulings";

/**
 * The oracle ids a card's rulings are filed under. Most cards have one at
 * the top. Reversible cards (two printings of possibly different cards on
 * one piece of cardboard) only have one on each face.
 */
export function rulingOracleIds(card: { oracle_id: string | null; card_faces: unknown }): string[] {
  if (card.oracle_id) return [card.oracle_id];
  if (!Array.isArray(card.card_faces)) return [];
  const ids = card.card_faces.flatMap((face: unknown) => {
    const id = (face as { oracle_id?: unknown } | null)?.oracle_id;
    return typeof id === "string" && id ? [id] : [];
  });
  return [...new Set(ids)];
}

/** Rulings from several oracle cards in one list, oldest first, without repeats. */
export function mergeRulings(lists: ScryfallRuling[][]): ScryfallRuling[] {
  const seen = new Set<string>();
  const merged: ScryfallRuling[] = [];
  for (const ruling of lists.flat()) {
    const key = `${ruling.published_at}\n${ruling.comment}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ruling);
  }
  // Stable, so same-day rulings keep their order.
  return lists.length > 1
    ? merged.sort((a, b) => a.published_at.localeCompare(b.published_at))
    : merged;
}

type RulingsDb = Pick<PrismaClient, "cardRuling" | "syncState">;

/**
 * A card's rulings from the CardRuling table, which the daily Scryfall sync
 * fills. Returns null when the database can't answer: no oracle id to look
 * up, or no row and the rulings sync has never finished (so "no row" might
 * just mean "not synced yet"). Callers can ask Scryfall then.
 */
export async function rulingsFromDb(
  db: RulingsDb,
  oracleIds: string[],
): Promise<ScryfallRuling[] | null> {
  if (oracleIds.length === 0) return null;

  const rows = await db.cardRuling.findMany({
    where: { oracle_id: { in: oracleIds } },
    select: { oracle_id: true, rulings: true },
  });
  if (rows.length > 0) {
    const byId = new Map(rows.map((row) => [row.oracle_id, readRulings({ data: row.rulings })]));
    return mergeRulings(oracleIds.map((id) => byId.get(id) ?? []));
  }

  const synced = await db.syncState.findUnique({
    where: { name: RULINGS_SYNC_NAME },
    select: { name: true },
  });
  return synced ? [] : null;
}
