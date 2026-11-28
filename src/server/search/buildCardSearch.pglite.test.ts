/**
 * @jest-environment node
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type PGlite } from "@electric-sql/pglite";

import { createMigratedDatabase } from "../../test/pglite";
import { parseQuery } from "~/utils/search/parseQuery";
import { buildCardSearch, type CardSearchRow } from "./buildCardSearch";

// Runs the real search SQL on an in-process Postgres with every migration,
// so a typo in a column name fails here and not on the search page.
let db: PGlite;

async function addCard(id: string, oracleId: string, releasedAt: string, set: string) {
  await db.query(
    `INSERT INTO "Card" (id, name, scryfall_uri, image_status, layout, oracle_id, released_at, "set", collector_number, rarity, finishes, lang)
     VALUES ($1, 'Lightning Bolt', 'https://scryfall.test', 'highres_scan', 'normal', $2, $3, $4, '161', 'common', '["nonfoil","foil"]', 'en')`,
    [id, oracleId, releasedAt, set],
  );
}

beforeAll(async () => {
  db = await createMigratedDatabase();
  await addCard("bolt-old", "bolt", "1993-08-05", "lea");
  await addCard("bolt-new", "bolt", "2018-03-16", "a25");
  await db.query(`INSERT INTO "CardPrice" ("cardId", prices) VALUES ('bolt-new', '{"usd":"3.23","usd_foil":"18.20"}')`);
}, 30_000);

afterAll(async () => {
  await db.close();
});

describe("buildCardSearch on Postgres", () => {
  it("returns the newest printing once, with its printing details and price", async () => {
    const sql = buildCardSearch(parseQuery("bolt").terms);

    const { rows } = await db.query<CardSearchRow>(sql.text, sql.values);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "bolt-new",
      oracle_id: "bolt",
      set: "a25",
      collector_number: "161",
      finishes: ["nonfoil", "foil"],
      prices: { usd: "3.23", usd_foil: "18.20" },
    });
  });

  it("gives a printing with no price row a null price", async () => {
    const sql = buildCardSearch(parseQuery("bolt s:lea").terms);

    const { rows } = await db.query<CardSearchRow>(sql.text, sql.values);

    expect(rows.map((row) => [row.id, row.prices])).toStrictEqual([["bolt-old", null]]);
  });
});
