import { fetchSetSymbol } from "~/server/scryfall/setSymbol";

import { GET } from "./route";

jest.mock("~/server/scryfall/setSymbol", () => ({ fetchSetSymbol: jest.fn() }));
const fetchMock = fetchSetSymbol as jest.MockedFunction<typeof fetchSetSymbol>;

const call = (code: string) =>
  GET(new Request(`https://x.test/api/set-symbol/${code}`), { params: Promise.resolve({ code }) });

describe("GET /api/set-symbol/[code]", () => {
  test("serves the SVG, cached and locked down", async () => {
    fetchMock.mockResolvedValue({ status: "ok", svg: "<svg></svg>" });
    const res = await call("m11");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<svg></svg>");
    expect(res.headers.get("Content-Type")).toMatch(/^image\/svg\+xml/);
    expect(res.headers.get("Cache-Control")).toMatch(/max-age=86400/);
    expect(res.headers.get("Content-Security-Policy")).toMatch(/default-src 'none'/);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(fetchMock).toHaveBeenCalledWith("m11");
  });

  test("404 for an unknown set, 502 when Scryfall is down", async () => {
    fetchMock.mockResolvedValue({ status: "not-found" });
    expect((await call("zzz")).status).toBe(404);
    fetchMock.mockResolvedValue({ status: "error" });
    const res = await call("m11");
    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
