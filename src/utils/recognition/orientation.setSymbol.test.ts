import type { ScanCard, ScanMatch, ScanMatchResult } from "~/server/api/routers/scan";
import { orderCorners, type Quad } from "./geometry";
import { recognizeOriented, type OrientedRecognitionDeps } from "./orientation";
import type { RgbaImage } from "./preprocess";
import { normalizeSymbol, type SymbolMask } from "./setSymbol";

// The symbol read off the card: an ellipse. Mocked so the test needn't draw a card.
const ellipse = (w: number, h: number) => {
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) mask[y * w + x] = ((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2 <= 1 ? 1 : 0;
  return mask;
};
const square = (n: number) => new Uint8Array(n * n).fill(1);

let mockShapeOnCard: { mask: Uint8Array; width: number; height: number; quality: number } | null = null;
jest.mock("./colourCues", () => {
  const actual = jest.requireActual<Record<string, unknown>>("./colourCues");
  return { ...actual, readSetSymbolShape: () => mockShapeOnCard };
});

function card(id: string, set: string): ScanCard {
  return {
    id,
    name: "Lightning Bolt",
    set,
    set_name: set.toUpperCase(),
    collector_number: "1",
    lang: "en",
    rarity: "rare",
    layout: "normal",
    image_uris: null,
    card_faces: null,
  };
}
const m = (c: ScanCard, similarity: number): ScanMatch => ({ card: c, face: 0, similarity });
const boltM11 = card("bolt-m11", "m11");
const bolt2xm = card("bolt-2xm", "2xm");

const image: RgbaImage = { data: new Uint8ClampedArray(4 * 6 * 4), width: 4, height: 6 };
const quad: Quad = orderCorners([
  { x: 0, y: 0 },
  { x: 63, y: 0 },
  { x: 63, y: 88 },
  { x: 0, y: 88 },
]);

function deps(server: ScanMatchResult, references?: Record<string, SymbolMask | null>): OrientedRecognitionDeps & {
  asked: string[][];
} {
  const asked: string[][] = [];
  return {
    asked,
    embedBurst: () => Promise.resolve([1]),
    embed: () => Promise.resolve([2]),
    ocr: () => Promise.resolve(null),
    match: () => Promise.resolve(server),
    ...(references
      ? {
          setSymbols: (codes: string[]) => {
            asked.push(codes);
            return Promise.resolve(references);
          },
        }
      : {}),
  };
}

const server: ScanMatchResult = { matches: [m(bolt2xm, 0.841), m(boltM11, 0.839)], printing: null };
const references = { m11: normalizeSymbol(ellipse(100, 85), 100, 85), "2xm": normalizeSymbol(square(50), 50, 50) };

describe("recognizeOriented with the set symbol", () => {
  it("scores the symbol against the candidates' sets and ranks again with it", async () => {
    mockShapeOnCard = { mask: ellipse(27, 23), width: 27, height: 23, quality: 0.8 };
    const d = deps(server, references);
    const out = await recognizeOriented({ cards: [image], best: image, quad }, d);

    expect(d.asked).toEqual([["2xm", "m11"]]);
    expect(out.setSymbol?.scores.m11).toBeGreaterThan(0.85);
    expect(out.setSymbol?.mask).toHaveLength(32 * 32);
    expect(out.result.candidates[0]!.card.id).toBe("bolt-m11");
  });

  it("leaves the ranking alone without a symbol read", async () => {
    mockShapeOnCard = null;
    const d = deps(server, references);
    const out = await recognizeOriented({ cards: [image], best: image, quad }, d);
    expect(d.asked).toEqual([]);
    expect(out.setSymbol).toBeUndefined();
    expect(out.result.candidates[0]!.card.id).toBe("bolt-2xm");
  });

  it("works without the set symbol loader, and when it fails", async () => {
    mockShapeOnCard = { mask: ellipse(27, 23), width: 27, height: 23, quality: 0.8 };
    const out = await recognizeOriented({ cards: [image], best: image, quad }, deps(server));
    expect(out.result.candidates[0]!.card.id).toBe("bolt-2xm");

    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const failing = { ...deps(server), setSymbols: () => Promise.reject(new Error("offline")) };
    const after = await recognizeOriented({ cards: [image], best: image, quad }, failing);
    expect(after.result.candidates[0]!.card.id).toBe("bolt-2xm");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
