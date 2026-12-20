/**
 * @jest-environment node
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type PGlite } from "@electric-sql/pglite";

import { createMigratedDatabase } from "../../test/pglite";
import { buildHistorySearch, buildSuggestSearch, type SuggestRow } from "./addSearch";

// The add panels' forgiving search (addSuggest flag) on a real Postgres with
// every migration, pg_trgm included.
let db: PGlite;

async function addCard(id: string, name: string, legalities: Record<string, string> | null = null) {
  await db.query(
    `INSERT INTO "Card" (id, name, scryfall_uri, image_status, layout, released_at, "set", collector_number, lang, legalities)
     VALUES ($1, $2, 'https://scryfall.test', 'highres_scan', 'normal', '2020-01-01', 'tst', $1, 'en', $3)`,
    [id, name, legalities ? JSON.stringify(legalities) : null],
  );
}

async function run(sql: { text: string; values: unknown[] }) {
  const { rows } = await db.query<SuggestRow>(sql.text, sql.values);
  return rows;
}

const suggest = (q: string, format?: string) => run(buildSuggestSearch(q, { limit: 10, offset: 0, format }));
const history = (user: string, q: string, format?: string) => run(buildHistorySearch(user, q, { limit: 5, format }));

beforeAll(async () => {
  db = await createMigratedDatabase();
  await addCard("bolt", "Lightning Bolt", { commander: "legal", standard: "not_legal" });
  await addCard("helix", "Lightning Helix", { commander: "legal", standard: "not_legal" });
  await addCard("elves", "Llanowar Elves", { commander: "legal", standard: "legal" });
  await addCard("elite", "Llanowar Elite", { commander: "legal", standard: "not_legal" });
  await addCard("ring", "Sol Ring", { commander: "legal", standard: "not_legal" });
  await addCard("ring-banned", "Solemn Simulacrum", { commander: "legal", standard: "not_legal" });
  await addCard("channel", "Channel", { commander: "banned" });

  await db.query(`INSERT INTO "User" (id, name) VALUES ('u1', 'Dana'), ('u2', 'Vic')`);
  await db.query(`INSERT INTO "Collection" (id, "userId", "updatedAt") VALUES ('c1', 'u1', now()), ('gone', 'u1', now())`);
  await db.query(`UPDATE "Collection" SET "deletedAt" = now() WHERE id = 'gone'`);
  await db.query(`INSERT INTO "Deck" (id, name, "userId", "updatedAt") VALUES ('d1', 'Elves', 'u1', now())`);
  await db.query(
    `INSERT INTO "CardsOnCollections" ("collectionId", "cardId", "updatedAt") VALUES ('c1', 'helix', now()), ('gone', 'ring', now())`,
  );
  await db.query(`INSERT INTO "CardsOnDecks" ("deckId", "cardId", "updatedAt") VALUES ('d1', 'elite', now())`);
}, 30_000);

afterAll(async () => {
  await db.close();
});

describe("buildSuggestSearch on Postgres", () => {
  it("finds names spelled a bit off", async () => {
    expect((await suggest("lightening bolt"))[0]?.name).toBe("Lightning Bolt");
    expect((await suggest("sol rng"))[0]?.name).toBe("Sol Ring");
    expect((await suggest("llanowar elfs")).map((row) => row.name)).toContain("Llanowar Elves");
  });

  it("still puts the exact name and then names starting with it first", async () => {
    const rows = await suggest("lightning");

    expect(rows.slice(0, 2).map((row) => row.name).sort()).toStrictEqual(["Lightning Bolt", "Lightning Helix"]);
  });

  it("puts names legal in the deck's format before the rest", async () => {
    const rows = await suggest("llanowar el", "standard");

    expect(rows[0]).toMatchObject({ name: "Llanowar Elves", legal: true });
    expect(rows.find((row) => row.name === "Llanowar Elite")?.legal).toBe(false);
  });

  it("leaves legality unknown without a format, and ignores a format that isn't a word", async () => {
    expect((await suggest("channel"))[0]?.legal).toBeNull();
    expect((await suggest("channel", "x'; drop table"))[0]?.legal).toBeNull();
    expect((await suggest("channel", "commander"))[0]?.legal).toBe(false);
  });

  it("takes LIKE wildcards literally", async () => {
    expect(await suggest("%%")).toStrictEqual([]);
  });
});

describe("buildHistorySearch on Postgres", () => {
  it("lists only names in the user's own collections and decks", async () => {
    expect((await history("u1", "lightning")).map((row) => row.name)).toStrictEqual(["Lightning Helix"]);
    expect((await history("u1", "llanowar")).map((row) => row.name)).toStrictEqual(["Llanowar Elite"]);
    expect(await history("u2", "lightning")).toStrictEqual([]);
  });

  it("leaves out deleted collections", async () => {
    expect(await history("u1", "sol ring")).toStrictEqual([]);
  });

  it("is forgiving too", async () => {
    expect((await history("u1", "lightnin helx")).map((row) => row.name)).toStrictEqual(["Lightning Helix"]);
  });
});
