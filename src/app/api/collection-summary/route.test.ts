import { type PrismaClient } from "@prisma/client";
import { type DeepMockProxy, type mockDeep, mockReset } from "jest-mock-extended";

import { prisma } from "~/server/db";

import { type CollectionSummary } from "~/server/collectionSummary/summary";

import { GET } from "./route";

jest.mock("~/server/db", () => {
  const actual = jest.requireActual<{ mockDeep: typeof mockDeep }>("jest-mock-extended");
  return { prisma: actual.mockDeep<PrismaClient>() };
});

const prismaMock = prisma as unknown as DeepMockProxy<PrismaClient>;
const env = process.env as Record<string, string | undefined>;
const original = {
  token: env.COLLECTION_SUMMARY_TOKEN,
  id: env.COLLECTION_SUMMARY_COLLECTION_ID,
};
const TOKEN = "k".repeat(40);

const call = (auth?: string, url = "https://vault.test/api/collection-summary") =>
  GET(new Request(url, { headers: auth === undefined ? {} : { authorization: auth } }));

const json = async (res: Response) => (await res.json()) as CollectionSummary;

const row = (over: Record<string, unknown>) => ({
  name: "Card",
  set_name: "Set",
  finish: "nonfoil",
  count: 1,
  nowUsd: 100,
  nowFoil: null,
  nowEtched: null,
  thenUsd: 100,
  thenFoil: null,
  thenEtched: null,
  ...over,
});

function arrange(rows: unknown[] = []) {
  prismaMock.collection.findFirst.mockResolvedValue({ id: "col" } as never);
  prismaMock.collectionValueSnapshot.findFirst.mockResolvedValue({
    day: new Date("2026-01-10T00:00:00Z"),
    totalCents: 12345,
    cardCount: 9,
  } as never);
  prismaMock.$queryRaw.mockResolvedValue(rows as never);
}

const noDatabaseCalls = () => {
  expect(prismaMock.collection.findFirst).not.toHaveBeenCalled();
  expect(prismaMock.collectionValueSnapshot.findFirst).not.toHaveBeenCalled();
  expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
};

beforeEach(() => {
  mockReset(prismaMock);
  env.COLLECTION_SUMMARY_TOKEN = TOKEN;
  env.COLLECTION_SUMMARY_COLLECTION_ID = "col";
});

afterEach(() => {
  for (const [key, value] of [
    ["COLLECTION_SUMMARY_TOKEN", original.token],
    ["COLLECTION_SUMMARY_COLLECTION_ID", original.id],
  ] as const) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
});

describe("GET /api/collection-summary", () => {
  test("is off (404) when nothing is set", async () => {
    delete env.COLLECTION_SUMMARY_TOKEN;
    delete env.COLLECTION_SUMMARY_COLLECTION_ID;
    const res = await call(`Bearer ${TOKEN}`);
    expect(res.status).toBe(404);
    noDatabaseCalls();
  });

  test("is off when the collection id is blank", async () => {
    env.COLLECTION_SUMMARY_COLLECTION_ID = "  ";
    expect((await call(`Bearer ${TOKEN}`)).status).toBe(404);
    noDatabaseCalls();
  });

  test("is off when the token is shorter than 32 characters", async () => {
    env.COLLECTION_SUMMARY_TOKEN = "short-token";
    expect((await call("Bearer short-token")).status).toBe(404);
    noDatabaseCalls();
  });

  test.each([undefined, "", "Bearer wrong", `Bearer ${"z".repeat(40)}`, TOKEN])(
    "answers 401 with no detail and no database call for %p",
    async (auth) => {
      const res = await call(auth);
      expect(res.status).toBe(401);
      expect(await res.text()).toBe("");
      expect(res.headers.get("cache-control")).toBe("no-store");
      noDatabaseCalls();
    }
  );

  test("a token in the URL is not accepted", async () => {
    const res = await call(undefined, `https://vault.test/api/collection-summary?token=${TOKEN}`);
    expect(res.status).toBe(401);
    noDatabaseCalls();
  });

  test("a soft-deleted or missing collection is 404", async () => {
    prismaMock.collection.findFirst.mockResolvedValue(null);
    expect((await call(`Bearer ${TOKEN}`)).status).toBe(404);
    expect(prismaMock.collection.findFirst).toHaveBeenCalledWith({
      where: { id: "col", deletedAt: null },
      select: { id: true },
    });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  test("404 when there is no snapshot yet", async () => {
    prismaMock.collection.findFirst.mockResolvedValue({ id: "col" } as never);
    prismaMock.collectionValueSnapshot.findFirst.mockResolvedValue(null);
    expect((await call(`Bearer ${TOKEN}`)).status).toBe(404);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  test("answers the contract, with only its fields, and no-store", async () => {
    arrange([row({ name: "Example Card", set_name: "Example Set", thenUsd: 9800, nowUsd: 10500 })]);
    const res = await call(`Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(await json(res)).toEqual({
      asOf: "2026-01-10",
      totalCents: 12345,
      cardCount: 9,
      priceChange: { since: "2026-01-07", cents: 700 },
      movers: [
        {
          name: "Example Card",
          setName: "Example Set",
          finish: "nonfoil",
          count: 1,
          cents: 10500,
          changeCents: 700,
          crossedCents: 10000,
        },
      ],
    });
  });

  test("uses a small, fixed number of queries", async () => {
    arrange([row({}), row({}), row({})]);
    await call(`Bearer ${TOKEN}`);
    expect(prismaMock.collection.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.collectionValueSnapshot.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
  });

  test("foil and etched copies use their own price column", async () => {
    arrange([
      row({ name: "Foil", finish: "foil", nowUsd: 100, thenUsd: 100, nowFoil: 3000, thenFoil: 2000 }),
      row({ name: "Etched", finish: "etched", nowEtched: 500, thenEtched: 400, nowUsd: 1, thenUsd: 1 }),
    ]);
    const body = await json(await call(`Bearer ${TOKEN}`));
    expect(body.movers.map((m) => [m.name, m.changeCents])).toStrictEqual([
      ["Foil", 1000],
      ["Etched", 100],
    ]);
  });

  test("an entry with no price on one day is skipped, never a gain", async () => {
    arrange([
      row({ name: "New", count: 5, thenUsd: null, nowUsd: 9999 }),
      row({ name: "Foil only", finish: "foil", nowFoil: 400, thenFoil: null }),
    ]);
    const body = await json(await call(`Bearer ${TOKEN}`));
    expect(body.priceChange.cents).toBe(0);
    expect(body.movers).toStrictEqual([]);
  });

  test("shows the totals even when nothing moved", async () => {
    arrange([]);
    const body = await json(await call(`Bearer ${TOKEN}`));
    expect(body).toMatchObject({ totalCents: 12345, cardCount: 9, movers: [] });
  });
});
