/**
 * @jest-environment node
 */
import { GET } from "./route";

const env = process.env as Record<string, string | undefined>;
const saved = env.NEXT_PUBLIC_BUILD_ID;

afterEach(() => {
  if (saved === undefined) delete env.NEXT_PUBLIC_BUILD_ID;
  else env.NEXT_PUBLIC_BUILD_ID = saved;
});

describe("GET /api/version", () => {
  test("answers with this deploy's id, never cached", async () => {
    env.NEXT_PUBLIC_BUILD_ID = "dpl_new";

    const response = GET();

    expect(await response.json()).toEqual({ id: "dpl_new" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("answers an empty id off Vercel", async () => {
    delete env.NEXT_PUBLIC_BUILD_ID;

    expect(await GET().json()).toEqual({ id: "" });
  });
});
