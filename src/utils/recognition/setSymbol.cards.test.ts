/**
 * The set symbol on Mat's own cards, flattened the way the scanner does,
 * against the real symbols of the sets those cards could be from (Scryfall's
 * SVGs, drawn at 128 px like browser/setSymbols.ts does, kept as PNGs).
 */
import { readdirSync } from "fs";
import { join } from "path";

import { readSetSymbolShape } from "./colourCues";
import { readPng } from "./__fixtures__/readPng";
import { orderCorners, warpQuad, type Quad } from "./geometry";
import { CARD_HEIGHT, CARD_WIDTH } from "./model";
import { artAt, scoreSetSymbol, type SymbolArt } from "./setSymbol";

const fixture = (name: string) => readPng(join(__dirname, "__fixtures__", name));
const q = (...n: number[]): Quad => orderCorners([0, 2, 4, 6].map((i) => ({ x: n[i]!, y: n[i + 1]! })));
const flat = (name: string, quad: Quad) => warpQuad(fixture(name), quad, CARD_WIDTH, CARD_HEIGHT);

const cards = {
  "Wood Elves (Kaldheim Commander, common)": [flat("wood-elves-frame.png", q(40, 22, 324, 18, 332, 428, 28, 432)), "khc"],
  "Imperious Perfect (Kaldheim Commander, rare, blue sleeve)": [
    flat("blue-sleeve-imperious-perfect.png", q(225, 67, 503, 63, 520, 462, 215, 471)),
    "khc",
  ],
  "Goblin Piledriver (Onslaught)": [
    flat("../../../../e2e/fixtures/goblin-piledriver-ons.png", q(238, 15, 560, 10, 562, 450, 258, 452)),
    "ons",
  ],
  "an Onslaught card on a dark mat": [flat("black-border-on-dark-mat.png", q(303, 18, 622, 10, 655, 472, 309, 478)), "ons"],
} as const;

const symbolDir = join(__dirname, "__fixtures__", "set-symbols");
const references = Object.fromEntries(
  readdirSync(symbolDir)
    .filter((name) => name.endsWith(".png"))
    .map((name) => {
      const png = readPng(join(symbolDir, name));
      const alpha = new Uint8Array(png.width * png.height);
      for (let k = 0; k < alpha.length; k++) alpha[k] = png.data[k * 4 + 3]!;
      const art: SymbolArt = { width: png.width, height: png.height, alpha };
      return [name.replace(".png", ""), { mask: new Uint8Array(0), art }];
    }),
);

describe("set symbols on real cards, compared at the size read", () => {
  it.each(Object.entries(cards))("%s: its own set comes first, clear of the rest", (_name, [card, set]) => {
    const shape = readSetSymbolShape(card, { wide: true });
    expect(shape).not.toBeNull();
    const read = scoreSetSymbol(shape!, references, { sized: true })!;
    const [best, ...rest] = Object.entries(read.scores).sort((a, b) => b[1] - a[1]);
    expect(best![0]).toBe(set);
    expect(best![1] - rest[0]![1]).toBeGreaterThanOrEqual(0.03);
  });

  it("reads holes in the symbol where the type line shows through", () => {
    const shape = readSetSymbolShape(cards["Wood Elves (Kaldheim Commander, common)"][0])!;
    const filled = shape.mask.reduce((a, b) => a + b, 0);
    const ink = shape.ink!.reduce((a, b) => a + b, 0);
    expect(ink).toBeLessThan(filled * 0.9);
  });

  it("finds M12's wide box only when wide symbols are let in", () => {
    const grenade = flat("goblin-grenade-frame.png", q(24, 20, 462, 20, 462, 620, 24, 620));
    expect(readSetSymbolShape(grenade)).toBeNull();
    const wide = readSetSymbolShape(grenade, { wide: true });
    expect(wide).not.toBeNull();
    expect(wide!.width / wide!.height).toBeGreaterThan(1.5);
  });
});

describe("artAt", () => {
  const square: SymbolArt = { width: 8, height: 8, alpha: new Uint8Array(64).fill(255) };

  it("draws a symbol at the size asked, keeping its shape", () => {
    const tall: SymbolArt = { width: 4, height: 8, alpha: new Uint8Array(32).fill(255) };
    const drawn = artAt(tall, 16, 0);
    expect([drawn.width, drawn.height]).toEqual([8, 16]);
    expect(drawn.mask.every((v) => v === 1)).toBe(true);
  });

  it("grows it by the outline's width all round", () => {
    const drawn = artAt(square, 4, 1);
    expect([drawn.width, drawn.height]).toEqual([6, 6]);
    // Corners stay empty: growth is one step in each direction, not a box.
    expect(drawn.mask[0]).toBe(0);
    expect(drawn.mask[1]).toBe(1);
  });
});
