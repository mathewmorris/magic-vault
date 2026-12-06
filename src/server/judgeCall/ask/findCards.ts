import { Prisma, type PrismaClient } from "@prisma/client";

import { bracketedNames, matchKey, namesInQuestion, normalize } from "./question";

/** The columns an Ask answer needs from one printing of a card. */
export type AskCardRow = {
  id: string;
  name: string;
  mana_cost: string | null;
  type_line: string | null;
  oracle_text: string | null;
  card_faces: unknown;
  image_uris: unknown;
  legalities: unknown;
  oracle_id: string | null;
};

type Db = Pick<PrismaClient, "$queryRaw">;

const COLUMNS = Prisma.sql`"id", "name", "mana_cost", "type_line", "oracle_text", "card_faces", "image_uris", "legalities", "oracle_id"`;
const REAL_CARDS = Prisma.sql`("lang" = 'en' OR "lang" IS NULL) AND "layout" NOT IN ('token', 'double_faced_token', 'emblem', 'art_series')`;
// The same as normalize() in question.ts, in SQL: front face, lowercase, common
// accents dropped, apostrophes gone, everything else that isn't a letter or digit one space.
const NAME_KEY = Prisma.sql`' ' || trim(regexp_replace(regexp_replace(translate(replace(lower(split_part("name", ' // ', 1)), 'æ', 'ae'), 'áàâäãåéèêëíìîïóòôöõúùûüñç', 'aaaaaaeeeeiiiiooooouuuunc'), '[''’\`]', '', 'g'), '[^a-z0-9]+', ' ', 'g')) || ' '`;
// One printing per card: one with a picture, newest first.
const BEST_PRINTING = Prisma.sql`"name", ("image_uris" IS NOT NULL OR "card_faces" IS NOT NULL) DESC, "released_at" DESC NULLS LAST`;

/**
 * The cards a question names, one printing each, in the order it names them.
 * Exact names come from a scan for every card name inside the question;
 * [[bracketed]] names that don't match exactly get the closest name instead,
 * so "[[thassa oracle]]" still finds Thassa's Oracle.
 */
export async function findCards(db: Db, question: string, limit = 4): Promise<AskCardRow[]> {
  const text = normalize(question);
  const candidates = await db.$queryRaw<AskCardRow[]>`
    SELECT DISTINCT ON ("name") ${COLUMNS}
    FROM "Card"
    WHERE ${REAL_CARDS} AND length("name") >= 3 AND strpos(${text}, ${NAME_KEY}) > 0
    ORDER BY ${BEST_PRINTING}
    LIMIT 60`;
  const byName = new Map(candidates.map((row) => [row.name, row]));
  const found = namesInQuestion(question, [...byName.keys()], limit).map((name) => byName.get(name)!);

  const foundKeys = new Set(found.map((row) => matchKey(row.name)));
  for (const term of bracketedNames(question)) {
    if (found.length >= limit) break;
    if (foundKeys.has(matchKey(term))) continue;
    const [closest] = await db.$queryRaw<AskCardRow[]>`
      SELECT ${COLUMNS}
      FROM "Card"
      WHERE ${REAL_CARDS} AND "name" % ${term}
      ORDER BY similarity("name", ${term}) DESC, ${BEST_PRINTING}
      LIMIT 1`;
    if (closest && !foundKeys.has(matchKey(closest.name))) {
      found.push(closest);
      foundKeys.add(matchKey(closest.name));
    }
  }
  return found;
}
