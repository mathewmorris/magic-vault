/**
 * @jest-environment node
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type PGlite } from "@electric-sql/pglite";

import { createMigratedDatabase } from "../../test/pglite";
import { buildNameSearch, type NameRow } from "./addSearch";

// Runs the add panels' name search on a real Postgres with every migration.
let db: PGlite;

async function addCard(id: string, name: string, set: string, number: string, releasedAt: string | null) {
  await db.query(
    `INSERT INTO "Card" (id, name, scryfall_uri, image_status, layout, released_at, "set", collector_number, lang)
     VALUES ($1, $2, 'https://scryfall.test', 'highres_scan', 'normal', $3, $4, $5, 'en')`,
    [id, name, releasedAt, set, number],
  );
}

async function names(query: Parameters<typeof buildNameSearch>[0], limit = 10, offset = 0) {
  const sql = buildNameSearch(query, { limit, offset });
  const { rows } = await db.query<NameRow>(sql.text, sql.values);
  return rows;
}

beforeAll(async () => {
  db = await createMigratedDatabase();
  await addCard("peaks", "Terror of the Peaks", "m21", "164", "2020-07-03");
  await addCard("terror-lea", "Terror", "lea", "130", "1993-08-05");
  await addCard("terror-10e", "Terror", "10e", "182", "2007-07-13");
  await addCard("terror-null", "Terror", "pxyz", "1", null);
  await addCard("terrorize", "Terrorize", "s99", "112", "1999-07-01");
  await addCard("wave", "Wave of Terror", "mmq", "164", "1999-10-04");
  await addCard("boots-cma", "Swiftfoot Boots", "cma", "233", "2017-03-10");
  await addCard("boots-c21", "Swiftfoot Boots", "c21", "263", "2021-04-23");
}, 30_000);

afterAll(async () => {
  await db.close();
});

describe("buildNameSearch on Postgres", () => {
  it("puts the exact name first, then names starting with it, one row per name", async () => {
    const rows = await names({ name: "terror" });

    expect(rows.map((row) => row.name)).toStrictEqual(["Terror", "Terrorize", "Terror of the Peaks", "Wave of Terror"]);
    expect(rows[0]).toMatchObject({ printings: 3, id: "terror-10e" });
  });

  it("keeps the exact name even when the list is cut short", async () => {
    const rows = await names({ name: "terror" }, 1);

    expect(rows.map((row) => row.name)).toStrictEqual(["Terror"]);
  });

  it("pages with an offset", async () => {
    const rows = await names({ name: "terror" }, 2, 2);

    expect(rows.map((row) => row.name)).toStrictEqual(["Terror of the Peaks", "Wave of Terror"]);
  });

  it("narrows to a set", async () => {
    const rows = await names({ name: "swiftfoot", set: "cma" });

    expect(rows).toStrictEqual([{ name: "Swiftfoot Boots", printings: 1, id: "boots-cma" }]);
  });

  it("finds a card by set and collector number alone", async () => {
    const rows = await names({ name: "", set: "cma", number: "233" });

    expect(rows.map((row) => row.id)).toStrictEqual(["boots-cma"]);
  });

  it("takes LIKE wildcards literally", async () => {
    expect(await names({ name: "%" })).toStrictEqual([]);
  });
});
