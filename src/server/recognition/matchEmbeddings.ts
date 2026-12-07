/**
 * Nearest-neighbour search over CardEmbedding (pgvector), plus the exact
 * set + collector number lookup that OCR of a card's bottom line feeds.
 *
 * Everything goes through an injected executor so the same SQL runs on
 * Prisma (`prisma.$queryRawUnsafe`) in the app and on PGlite in tests.
 */

import { EMBED_MODEL } from "../../utils/recognition/model";
import { toVectorLiteral } from "../../utils/recognition/vector";

/** Runs one SQL statement with $1, $2, ... parameters and returns its rows. */
export type SqlExecutor = <Row = Record<string, unknown>>(
  sql: string,
  params: unknown[],
) => Promise<Row[]>;

/**
 * Optional: runs `fn` inside a transaction, handing it an executor bound to
 * that transaction. HNSW returns at most hnsw.ef_search rows (default 40),
 * so when a search wants more candidates than that it raises ef_search with
 * SET LOCAL inside one. Smaller searches skip the transaction (one round
 * trip instead of four). Without it, big searches just get fewer candidates.
 */
export type SqlTransaction = <T>(fn: (exec: SqlExecutor) => Promise<T>) => Promise<T>;

export type NearestCard = { cardId: string; face: number; similarity: number };

export const MAX_MATCH_LIMIT = 50;

/** HNSW returns at most ef_search rows, so candidates can't exceed it. */
const DEFAULT_EF_SEARCH = 40;

function assertEmbedding(embedding: readonly number[], dims: number): string {
  if (embedding.length !== dims) {
    throw new Error(`Embedding has ${embedding.length} values, expected ${dims}`);
  }
  return toVectorLiteral(embedding);
}

function assertLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_MATCH_LIMIT) {
    throw new Error(`limit must be a whole number from 1 to ${MAX_MATCH_LIMIT}`);
  }
  return limit;
}

/**
 * How many raw neighbours to pull for `limit` cards. Double-faced cards can
 * put two rows (one per face) in the neighbourhood, so fetch extra and keep
 * the best face of each card.
 */
export function candidateCount(limit: number): number {
  return Math.min(assertLimit(limit) * 2, MAX_MATCH_LIMIT * 2);
}

/**
 * The search SQL. $1 is the query vector, $2 the model id. The inner query
 * is the plain `ORDER BY embedding <=> $1 LIMIT n` shape the HNSW index
 * serves; deduping and re-sorting happen on its small result.
 */
export function buildNearestSql(limit: number, dims: number = EMBED_MODEL.dims): string {
  const candidates = candidateCount(limit);
  const vector = `$1::halfvec(${dims})`;
  return `
WITH candidates AS (
  SELECT "cardId", "face", "embedding" <=> ${vector} AS distance
  FROM "CardEmbedding"
  WHERE "modelId" = $2
  ORDER BY "embedding" <=> ${vector}
  LIMIT ${candidates}
),
best_face AS (
  SELECT DISTINCT ON ("cardId") "cardId", "face", distance
  FROM candidates
  ORDER BY "cardId", distance, "face"
)
SELECT "cardId", "face", (1 - distance)::float8 AS similarity
FROM best_face
ORDER BY distance, "cardId"
LIMIT ${limit}`.trim();
}

type NearestRow = { cardId: string; face: number | bigint; similarity: number | string };

export async function findNearestCards(
  exec: SqlExecutor,
  input: { embedding: readonly number[]; modelId: string; limit: number; dims?: number },
  options: { transaction?: SqlTransaction } = {},
): Promise<NearestCard[]> {
  const dims = input.dims ?? EMBED_MODEL.dims;
  const literal = assertEmbedding(input.embedding, dims);
  const sql = buildNearestSql(input.limit, dims);
  const params = [literal, input.modelId];
  const efSearch = Math.max(DEFAULT_EF_SEARCH, candidateCount(input.limit));

  const rows =
    options.transaction && efSearch > DEFAULT_EF_SEARCH
      ? await options.transaction(async (tx) => {
          // efSearch is a whole number we computed, never user text.
          await tx(`SET LOCAL hnsw.ef_search = ${efSearch}`, []);
          return tx<NearestRow>(sql, params);
        })
      : await exec<NearestRow>(sql, params);

  return rows.map((row) => ({
    cardId: row.cardId,
    face: Number(row.face),
    similarity: Number(row.similarity),
  }));
}

/** "0157" -> "157", " 12a " -> "12a", "0" stays "0". */
export function normalizeCollectorNumber(value: string): string {
  return value.trim().replace(/^0+(?=.)/, "");
}

/**
 * Printing lookup by what the collector line and title bar read. Set codes
 * match case-insensitively (Scryfall stores them lowercase, so the input is
 * lowercased and the (set, collector_number) index still applies); collector
 * numbers match after trimming and dropping leading zeros on both sides.
 *
 * With a name, a card in the set with that name (either face of a double
 * faced card) wins over the exact number: OCR drops the thin edge digits of
 * a collector number ("87" for "187") far more often than it misreads a
 * whole name, and a set rarely prints two cards with one name. Among those,
 * the one whose number holds the digits read wins. Without a name match it's
 * the exact number, as before. Ties: English first, then the lowest id.
 *
 * Tokens print their parent set's code ("NEO") but Scryfall files them under
 * a token set ("tneo"), so that set is searched too. The set read wins a tie,
 * so a token only comes back when its name matches or the set itself has no
 * card with that number.
 */
export function buildPrintingSql(): string {
  const number = `regexp_replace(btrim("collector_number"), '^0+(?=.)', '')`;
  const named = `($3::text IS NOT NULL AND (lower("name") = $3 OR left(lower("name"), length($3) + 4) = $3 || ' // '))`;
  return `
SELECT "id"
FROM "Card"
WHERE ("set" = $1 OR "set" = 't' || $1)
  AND (${number} = $2 OR ${named})
ORDER BY ${named} DESC,
  ("set" = $1) DESC,
  (${number} = $2) DESC,
  (strpos(${number}, $2) > 0) DESC,
  ("lang" = 'en') DESC NULLS LAST,
  "id"
LIMIT 1`.trim();
}

export async function findPrinting(
  exec: SqlExecutor,
  input: { set: string; collectorNumber: string; name?: string | null },
): Promise<{ id: string } | null> {
  const set = input.set.trim().toLowerCase();
  const collectorNumber = normalizeCollectorNumber(input.collectorNumber);
  if (!set || !collectorNumber) return null;
  const trimmedName = input.name?.trim().toLowerCase();
  const name = trimmedName ? trimmedName : null;
  const rows = await exec<{ id: string }>(buildPrintingSql(), [set, collectorNumber, name]);
  return rows[0] ? { id: rows[0].id } : null;
}

/** Most printings one name lookup returns (basic lands have hundreds). */
export const MAX_NAMED_PRINTINGS = 40;

/**
 * Printings of the card whose name is closest to what the title bar read,
 * for cards whose collector line names no set (most cards before 2015). The
 * name is matched with pg_trgm (the trigram index on "name"), so a letter or
 * two of OCR noise still finds it; the front face of a double faced card
 * counts as its name. Both conditions use that index (no sequential scan). Only the one closest name's printings come back, and
 * only when it's close enough (NAMED_MIN_SIMILARITY, trigram similarity: two wrong letters in "Goblin Grenade" is 0.47); the ranking in fuse.ts checks
 * the name again before using any of them.
 *
 * $1 name (lowercase), $2 collector number read (or null), $3 language (or null).
 * Order: the number read first, then the language read (English when none),
 * then newest, then id.
 */
export const NAMED_MIN_SIMILARITY = 0.4;

export function buildNamedPrintingsSql(): string {
  const number = `regexp_replace(btrim("collector_number"), '^0+(?=.)', '')`;
  const sim = `GREATEST(similarity(lower("name"), $1), similarity(lower(split_part("name", ' // ', 1)), $1))`;
  const sameSet = `($4::text IS NOT NULL AND lower("set") = $4)`;
  const sameNumber = `($2::text IS NOT NULL AND ${number} = $2)`;
  // The two closest names: the first one's printings come back, and how far
  // the second trails it says whether the read could be another card.
  return `
WITH "closest" AS (
  SELECT "name", MAX(${sim}) AS "sim"
  FROM "Card"
  WHERE "name" % $1 OR "name" ILIKE $1 || ' // %'
  GROUP BY "name"
  ORDER BY "sim" DESC, "name"
  LIMIT 2
), "best" AS (
  SELECT "name", "sim" FROM "closest" ORDER BY "sim" DESC, "name" LIMIT 1
)
SELECT "Card"."id", "best"."sim" AS "sim",
  (SELECT MAX("sim") FROM "closest" WHERE "closest"."name" <> "best"."name") AS "next"
FROM "Card" JOIN "best" ON "Card"."name" = "best"."name"
WHERE "best"."sim" >= ${NAMED_MIN_SIMILARITY}
ORDER BY (${sameSet} AND ${sameNumber}) DESC,
  ${sameSet} DESC,
  ${sameNumber} DESC,
  ("lang" = COALESCE($3::text, 'en')) DESC NULLS LAST,
  "released_at" DESC NULLS LAST,
  "Card"."id"
LIMIT ${MAX_NAMED_PRINTINGS}`.trim();
}

/** The card a name read points to, and how sure that pick is. */
export type NamedCard = {
  /** Its printings, likeliest first (see buildNamedPrintingsSql). */
  ids: string[];
  /** Trigram similarity of the read to the card's name, 0..1. */
  similarity: number;
  /** The next closest name's similarity, or null when nothing else came close. */
  next: number | null;
};

export async function findNamedCard(
  exec: SqlExecutor,
  input: { name: string; collectorNumber?: string | null; lang?: string | null; set?: string | null },
): Promise<NamedCard | null> {
  // No LIKE wildcards: the name goes into an ILIKE pattern for double faced cards.
  const name = input.name.replace(/[%_\\]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 200);
  if (name.length < 3) return null;
  const number = input.collectorNumber?.trim() ? normalizeCollectorNumber(input.collectorNumber) : null;
  const lang = input.lang?.trim() ? input.lang.trim().toLowerCase() : null;
  const set = input.set?.trim() ? input.set.trim().toLowerCase() : null;
  const rows = await exec<{ id: string; sim: number | string; next: number | string | null }>(buildNamedPrintingsSql(), [
    name,
    number,
    lang,
    set,
  ]);
  const first = rows[0];
  if (!first) return null;
  return {
    ids: rows.map((row) => row.id),
    similarity: Math.round(Number(first.sim) * 1000) / 1000,
    next: first.next === null || first.next === undefined ? null : Math.round(Number(first.next) * 1000) / 1000,
  };
}

export async function findPrintingsByName(
  exec: SqlExecutor,
  input: { name: string; collectorNumber?: string | null; lang?: string | null; set?: string | null },
): Promise<string[]> {
  return (await findNamedCard(exec, input))?.ids ?? [];
}
