import { join } from "path";
import { readPng } from "./__fixtures__/readPng";
import { orderCorners, rotate180, warpQuad, type Quad } from "./geometry";
import { readUpright, turnUpright } from "./upright";

const fixture = (name: string) => readPng(join(__dirname, "__fixtures__", name));
const q = (...n: number[]): Quad => orderCorners([0, 2, 4, 6].map((i) => ({ x: n[i]!, y: n[i + 1]! })));
const flat = (name: string, quad: Quad) => warpQuad(fixture(name), quad, 122, 170);

// Mat's own cards, flattened the way the scanner does.
const cards = {
  "Wood Elves (sleeved)": flat("wood-elves-frame.png", q(40, 22, 324, 18, 332, 428, 28, 432)),
  "Goblin Grenade (M12)": flat("goblin-grenade-frame.png", q(24, 20, 462, 20, 462, 620, 24, 620)),
  "Imperious Perfect (blue sleeve)": flat("blue-sleeve-imperious-perfect.png", q(225, 67, 503, 63, 520, 462, 215, 471)),
  "Goblin Piledriver (Onslaught)": flat("../../../../e2e/fixtures/goblin-piledriver-ons.png", q(238, 15, 560, 10, 562, 450, 258, 452)),
  "black border on a dark mat": flat("black-border-on-dark-mat.png", q(303, 18, 622, 10, 655, 472, 309, 478)),
};

describe("readUpright", () => {
  it.each(Object.entries(cards))("reads %s right side up, and upside down when turned", (_name, card) => {
    expect(readUpright(card).turn).toBe(0);
    expect(readUpright(rotate180(card)).turn).toBe(180);
  });

  it("reads Mat's two upside-down snaps as upside down", () => {
    expect(readUpright(fixture("snap-upside-down-1.png")).turn).toBe(180);
    expect(readUpright(fixture("snap-upside-down-2.png")).turn).toBe(180);
  });

  it("won't guess on a full-art token, either way round", () => {
    const token = fixture("snap-token-full-art.png");
    expect(readUpright(token).turn).toBeNull();
    expect(readUpright(rotate180(token)).turn).toBeNull();
  });

  it("won't guess on a card with a text box at each end (a flip card)", () => {
    const card = cards["Goblin Grenade (M12)"];
    const flip = { ...card, data: new Uint8ClampedArray(card.data) };
    // Copy the lower half, turned, over the upper half.
    const turned = rotate180(card);
    const half = (flip.width * Math.floor(flip.height / 2)) * 4;
    flip.data.set(turned.data.subarray(0, half), 0);
    expect(readUpright(flip).turn).toBeNull();
  });

  it("won't guess on a flat grey picture", () => {
    const grey = { width: 60, height: 84, data: new Uint8ClampedArray(60 * 84 * 4).fill(128) };
    expect(readUpright(grey).turn).toBeNull();
  });
});

describe("turnUpright", () => {
  it("turns an upside-down card round and leaves an upright one alone", () => {
    const card = cards["Wood Elves (sleeved)"];
    expect(turnUpright(card).card).toBe(card);
    const fixed = turnUpright(rotate180(card));
    expect(fixed.read.turn).toBe(180);
    expect(Array.from(fixed.card.data.subarray(0, 400))).toEqual(Array.from(card.data.subarray(0, 400)));
  });
});
