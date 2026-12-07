import { Prisma } from "@prisma/client";

/**
 * The add-cards panels search in two steps: pick a card name, then pick one
 * of its printings. This file holds the pieces of the first step that don't
 * need a database: reading set codes and collector numbers out of what was
 * typed, and the SQL that lists matching names.
 */

/** What the add box was asked for, once set codes and numbers are read out. */
export type AddQuery = {
  /** Words to find in the card name; empty for "cma 233". */
  name: string;
  /** A word that could be a set code ("cma"); checked against the database later. */
  set?: string;
  /** A collector number ("233", "76s", "PF19-1"). */
  number?: string;
};

const SET_CODE = /^[a-z0-9]{2,6}$/i;
// "233", "76s", "et208", "PF19-1", "CLB-187": a digit somewhere, short.
const COLLECTOR_NUMBER = /^(?=.*\d)[a-z0-9★-]{1,10}$/i;

/**
 * Ways to read the typed words with a set code in them, most likely first:
 * "swiftfoot cma", "cma swiftfoot", "cma 233", "swiftfoot cma 233".
 * Returns nothing when no word can be a set code next to something else.
 */
export function setReadings(typed: string): AddQuery[] {
  const words = typed.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return [];
  const readings: AddQuery[] = [];
  const last = words[words.length - 1]!;
  const beforeLast = words[words.length - 2]!;

  // "... cma 233": a set code then a number at the end.
  if (COLLECTOR_NUMBER.test(last) && SET_CODE.test(beforeLast)) {
    readings.push({ name: words.slice(0, -2).join(" "), set: beforeLast.toLowerCase(), number: last });
  }
  // "swiftfoot cma": the set code last.
  if (SET_CODE.test(last)) {
    readings.push({ name: words.slice(0, -1).join(" "), set: last.toLowerCase() });
  }
  // "cma swiftfoot" or "cma 233".
  const first = words[0]!;
  if (SET_CODE.test(first)) {
    const rest = words.slice(1);
    const tail = rest[rest.length - 1]!;
    if (rest.length === 1 && COLLECTOR_NUMBER.test(tail)) {
      readings.push({ name: "", set: first.toLowerCase(), number: tail });
    } else {
      readings.push({ name: rest.join(" "), set: first.toLowerCase() });
    }
  }
  // A reading with neither a name nor a number would list a whole set.
  return readings.filter((reading) => reading.name.length > 0 || reading.number);
}

/** Escapes LIKE's wildcards so "50%" or "_" in a name are taken literally. */
export function likeEscape(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** One card name in the first step, with its newest printing to show. */
export type NameRow = {
  name: string;
  /** How many printings match (all of them, or only the set asked for). */
  printings: number;
  /** The newest matching printing, for the picture. */
  id: string;
};

/**
 * Lists card names containing the typed words, one row per name, closest
 * match first: the exact name, then names that start with it, then the rest,
 * shorter names before longer ones. So "terror" puts Terror above Terror of
 * the Peaks, and a long list never pushes the exact card out.
 */
export function buildNameSearch(query: AddQuery, options: { limit: number; offset: number }): Prisma.Sql {
  const filters: Prisma.Sql[] = [];
  if (query.name) {
    filters.push(Prisma.sql`name ILIKE ${`%${likeEscape(query.name)}%`}`);
  }
  if (query.set) filters.push(Prisma.sql`"set" = ${query.set}`);
  if (query.number) filters.push(Prisma.sql`lower(collector_number) = lower(${query.number})`);
  const where = filters.length > 0 ? Prisma.join(filters, " AND ") : Prisma.sql`TRUE`;
  const typed = query.name.toLowerCase();

  return Prisma.sql`
    SELECT name,
           count(*)::int AS printings,
           (array_agg(id ORDER BY released_at DESC NULLS LAST, id))[1] AS id
    FROM "Card"
    WHERE ${where}
    GROUP BY name
    ORDER BY (lower(name) = ${typed}) DESC,
             (lower(name) LIKE ${`${likeEscape(typed)}%`}) DESC,
             length(name),
             name
    LIMIT ${options.limit} OFFSET ${options.offset}`;
}
