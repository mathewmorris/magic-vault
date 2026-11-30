import { prisma } from "~/server/db";
import type * as cardImage from "~/server/scryfall/cardImage";
import { fetchCardImage } from "~/server/scryfall/cardImage";
import { isFeatureEnabled } from "~/utils/featureFlags";

import { GET } from "./route";

jest.mock("~/server/db", () => ({ prisma: { card: { findUnique: jest.fn() } } }));
jest.mock("~/utils/featureFlags", () => ({ isFeatureEnabled: jest.fn() }));
jest.mock("~/server/scryfall/cardImage", () => ({
  ...jest.requireActual<typeof cardImage>("~/server/scryfall/cardImage"),
  fetchCardImage: jest.fn(),
}));

const findUnique = prisma.card.findUnique as unknown as jest.Mock;
const fetchMock = fetchCardImage as jest.MockedFunction<typeof fetchCardImage>;
const flag = isFeatureEnabled as jest.MockedFunction<typeof isFeatureEnabled>;

const ID = "5f0a29e2-0d5a-4f3b-9c6d-3f2a1b0c9d8e";
const call = (id: string, query = "") =>
  GET(new Request(`https://x.test/api/card-image/${id}${query}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  flag.mockReturnValue(true);
});

describe("GET /api/card-image/[id]", () => {
  test("serves the printing's normal picture from Scryfall, cached", async () => {
    findUnique.mockResolvedValue({
      image_uris: { normal: "https://cards.scryfall.io/normal/front/a/b/ab.jpg" },
      card_faces: null,
    });
    fetchMock.mockResolvedValue({ status: "ok", bytes: new Uint8Array([1, 2, 3]).buffer, contentType: "image/jpeg" });
    const res = await call(ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("Cache-Control")).toMatch(/s-maxage/);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchMock).toHaveBeenCalledWith("https://cards.scryfall.io/normal/front/a/b/ab.jpg");
  });

  test("a double-faced card's back", async () => {
    findUnique.mockResolvedValue({
      image_uris: null,
      card_faces: [
        { image_uris: { normal: "https://cards.scryfall.io/normal/front/x.jpg" } },
        { image_uris: { normal: "https://cards.scryfall.io/normal/back/x.jpg" } },
      ],
    });
    fetchMock.mockResolvedValue({ status: "ok", bytes: new ArrayBuffer(1), contentType: "image/jpeg" });
    await call(ID, "?face=1");
    expect(fetchMock).toHaveBeenCalledWith("https://cards.scryfall.io/normal/back/x.jpg");
  });

  test("never fetches anything but Scryfall's image host", async () => {
    findUnique.mockResolvedValue({ image_uris: { normal: "https://evil.example/x.jpg" }, card_faces: null });
    expect((await call(ID)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("404 when the scanner is off, the id isn't a card id or there's no such card", async () => {
    flag.mockReturnValue(false);
    expect((await call(ID)).status).toBe(404);
    flag.mockReturnValue(true);
    expect((await call("../../etc")).status).toBe(404);
    findUnique.mockResolvedValue(null);
    expect((await call(ID)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("502 when Scryfall doesn't answer", async () => {
    findUnique.mockResolvedValue({ image_uris: { normal: "https://cards.scryfall.io/normal/a.jpg" }, card_faces: null });
    fetchMock.mockResolvedValue({ status: "error" });
    const res = await call(ID);
    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
