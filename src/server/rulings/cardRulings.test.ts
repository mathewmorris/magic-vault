import prismaMock from "singleton";

import { RULINGS_SYNC_NAME, mergeRulings, rulingOracleIds, rulingsFromDb } from "./cardRulings";

const FIRE_ICE = "ae92942b-919c-4ea9-b693-85fcef765d5a";
const FRONT = "11111111-1111-4111-8111-111111111111";
const BACK = "22222222-2222-4222-8222-222222222222";

const ruling = (published_at: string, comment: string, source = "wotc") => ({
  source,
  published_at,
  comment,
});

describe("rulingOracleIds", () => {
  test("uses the card's own oracle id (normal, split, double-faced cards)", () => {
    expect(rulingOracleIds({ oracle_id: FIRE_ICE, card_faces: [{ oracle_id: "ignored" }] })).toEqual([FIRE_ICE]);
  });

  test("falls back to each face's oracle id (reversible cards), without repeats", () => {
    expect(
      rulingOracleIds({
        oracle_id: null,
        card_faces: [{ oracle_id: FRONT }, { oracle_id: BACK }, { oracle_id: FRONT }, "junk", { name: "x" }],
      }),
    ).toEqual([FRONT, BACK]);
  });

  test("is empty when there's nothing to look up", () => {
    expect(rulingOracleIds({ oracle_id: null, card_faces: null })).toEqual([]);
  });
});

describe("mergeRulings", () => {
  test("keeps one card's rulings in their order", () => {
    const list = [ruling("2020-01-01", "b"), ruling("2019-01-01", "a")];
    expect(mergeRulings([list])).toEqual(list);
  });

  test("merges faces oldest first and drops repeats", () => {
    expect(
      mergeRulings([
        [ruling("2021-01-01", "shared"), ruling("2023-01-01", "front only")],
        [ruling("2020-01-01", "back only"), ruling("2021-01-01", "shared")],
      ]),
    ).toEqual([ruling("2020-01-01", "back only"), ruling("2021-01-01", "shared"), ruling("2023-01-01", "front only")]);
  });
});

describe("rulingsFromDb", () => {
  test("returns the stored rulings, dropping malformed entries", async () => {
    prismaMock.cardRuling.findMany.mockResolvedValue([
      { oracle_id: FIRE_ICE, rulings: [ruling("2004-10-04", "Fuse it."), { comment: 3 }] },
    ] as never);

    await expect(rulingsFromDb(prismaMock, [FIRE_ICE])).resolves.toEqual([ruling("2004-10-04", "Fuse it.")]);
    expect(prismaMock.cardRuling.findMany).toHaveBeenCalledWith({
      where: { oracle_id: { in: [FIRE_ICE] } },
      select: { oracle_id: true, rulings: true },
    });
    expect(prismaMock.syncState.findUnique).not.toHaveBeenCalled();
  });

  test("returns [] for a card with no row once the rulings sync has run", async () => {
    prismaMock.cardRuling.findMany.mockResolvedValue([]);
    prismaMock.syncState.findUnique.mockResolvedValue({ name: RULINGS_SYNC_NAME } as never);

    await expect(rulingsFromDb(prismaMock, [FIRE_ICE])).resolves.toEqual([]);
    expect(prismaMock.syncState.findUnique).toHaveBeenCalledWith({
      where: { name: RULINGS_SYNC_NAME },
      select: { name: true },
    });
  });

  test("returns null (ask Scryfall) when there's no row and no sync yet", async () => {
    prismaMock.cardRuling.findMany.mockResolvedValue([]);
    prismaMock.syncState.findUnique.mockResolvedValue(null);

    await expect(rulingsFromDb(prismaMock, [FIRE_ICE])).resolves.toBeNull();
  });

  test("returns null without a query when the card has no oracle id", async () => {
    await expect(rulingsFromDb(prismaMock, [])).resolves.toBeNull();
    expect(prismaMock.cardRuling.findMany).not.toHaveBeenCalled();
  });
});
