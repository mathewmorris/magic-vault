import { type PrismaClient } from "@prisma/client";
import { type DeepMockProxy, type mockDeep } from "jest-mock-extended";

import { prisma } from "~/server/db";

import { GET } from "./route";

jest.mock("~/server/db", () => {
  const actual = jest.requireActual<{ mockDeep: typeof mockDeep }>("jest-mock-extended");
  return { prisma: actual.mockDeep<PrismaClient>() };
});

const prismaMock = prisma as unknown as DeepMockProxy<PrismaClient>;
const env = process.env as Record<string, string | undefined>;
const originalSecret = env.CRON_SECRET;

afterEach(() => {
  if (originalSecret === undefined) delete env.CRON_SECRET;
  else env.CRON_SECRET = originalSecret;
});

const call = (authorization?: string) =>
  GET(
    new Request("https://magic-vault-git-x-magicians.vercel.app/api/collections/cleanup", {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );

describe("collection cleanup cron", () => {
  test("refuses everyone when no secret is set, including 'Bearer undefined'", async () => {
    delete env.CRON_SECRET;
    for (const auth of [undefined, "Bearer undefined", "Bearer ", "Bearer"]) {
      expect((await call(auth)).status).toBe(401);
    }
    env.CRON_SECRET = "";
    expect((await call("Bearer ")).status).toBe(401);
    expect(prismaMock.collection.findMany).not.toHaveBeenCalled();
  });

  test("refuses a wrong secret", async () => {
    env.CRON_SECRET = "s3cret";
    expect((await call("Bearer nope")).status).toBe(401);
    expect(prismaMock.collection.findMany).not.toHaveBeenCalled();
  });

  test("runs with the right secret", async () => {
    env.CRON_SECRET = "s3cret";
    prismaMock.collection.findMany.mockResolvedValue([]);
    prismaMock.collection.deleteMany.mockResolvedValue({ count: 0 });
    const response = await call("Bearer s3cret");
    expect(response.status).not.toBe(401);
    expect(prismaMock.collection.findMany).toHaveBeenCalled();
  });
});
