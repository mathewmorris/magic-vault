/**
 * The scorecard for Mat's own card photos (__fixtures__/real-cards/cards.json).
 *
 * Each photo is put through the parts of the scanner that run in Node, and
 * each part gets a pass or a miss:
 *   find     OpenCV finds the card, corners within 5% of the card's height of
 *            where they really are
 *   upright  the flattened card is read the right way up
 *   set      the set symbol's best match is the card's own set, out of every
 *            symbol on file (__fixtures__/set-symbols)
 * Name and collector number need the OCR, which only runs in the browser, so
 * they aren't graded here yet.
 *
 * The scorecard is printed every run. A card's "expect" list names the parts
 * that already pass on it: those must keep passing, so a change that breaks
 * one fails the build. A bad photo can miss everything and still be useful,
 * as a record of what to fix next.
 */
import { beforeAll, describe, expect, it } from "@jest/globals";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";

import { readPng } from "./__fixtures__/readPng";
import { opencvDetect } from "./browser/detector";
import { loadOpenCv, type Cv } from "./browser/opencv";
import { readSetSymbolShape } from "./colourCues";
import { orderCorners, rotate180, warpQuad, type Quad } from "./geometry";
import { CARD_HEIGHT, CARD_WIDTH } from "./model";
import type { RgbaImage } from "./preprocess";
import { scoreSetSymbol, type SymbolArt, type SymbolReference } from "./setSymbol";
import { readUpright } from "./upright";

const PARTS = ["find", "upright", "set"] as const;
type Part = (typeof PARTS)[number];
type Grade = "pass" | "miss" | "n/a";

export type RealCard = {
  /** The photo, relative to __fixtures__. */
  photo: string;
  name: string;
  set: string;
  number: string | null;
  looks: "good" | "bad";
  /** What makes it hard: "glare", "blur", "clear sleeve", ... */
  trouble: string[];
  /** The card's corners in the photo, read by eye: x, y four times, any order. */
  card: number[];
  /** True when the card is upside down in the photo. */
  upsideDown?: boolean;
  /** The parts that pass on it today and must keep passing. */
  expect: Part[];
};

const FIXTURES = join(__dirname, "__fixtures__");
const labels = JSON.parse(readFileSync(join(FIXTURES, "real-cards", "cards.json"), "utf8")) as { cards: RealCard[] };

const symbolDir = join(FIXTURES, "set-symbols");
const references: Record<string, SymbolReference> = Object.fromEntries(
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

const toQuad = (n: number[]): Quad => orderCorners([0, 2, 4, 6].map((i) => ({ x: n[i]!, y: n[i + 1]! })));

function gradeFind(cv: Cv, photo: RgbaImage, truth: Quad): { grade: Grade; note: string } {
  const found = opencvDetect(cv, photo);
  if (!found) return { grade: "miss", note: "no card found" };
  const height = Math.hypot(truth[3].x - truth[0].x, truth[3].y - truth[0].y);
  // The found outline may start at any corner, so try each turn of it.
  let worst = Infinity;
  for (let shift = 0; shift < 4; shift++) {
    const off = Math.max(
      ...truth.map((p, i) => {
        const q = found.quad[(i + shift) % 4]!;
        return Math.hypot(p.x - q.x, p.y - q.y);
      }),
    );
    worst = Math.min(worst, off);
  }
  const share = worst / height;
  return { grade: share <= 0.05 ? "pass" : "miss", note: `corners off by ${Math.round(share * 100)}%` };
}

function gradeCard(cv: Cv, card: RealCard): Record<Part, { grade: Grade; note: string }> {
  const photo = readPng(join(FIXTURES, card.photo));
  const truth = toQuad(card.card);
  const asTaken = warpQuad(photo, truth, CARD_WIDTH, CARD_HEIGHT);
  const flat = card.upsideDown ? rotate180(asTaken) : asTaken;

  const turn = readUpright(asTaken).turn;
  const wanted = card.upsideDown ? 180 : 0;
  const upright = { grade: (turn === wanted ? "pass" : "miss") as Grade, note: `read ${turn ?? "unsure"}` };

  let set: { grade: Grade; note: string };
  if (!references[card.set]) {
    set = { grade: "n/a", note: `no ${card.set} symbol on file` };
  } else {
    const shape = readSetSymbolShape(flat, { wide: true });
    const read = shape && scoreSetSymbol(shape, references, { sized: true });
    if (!read) set = { grade: "miss", note: "no symbol found" };
    else {
      const [best] = Object.entries(read.scores).sort((a, b) => b[1] - a[1]);
      set = { grade: best![0] === card.set ? "pass" : "miss", note: `best ${best![0]} ${best![1].toFixed(2)}` };
    }
  }

  return { find: gradeFind(cv, photo, truth), upright, set };
}

let cv: Cv;
const results = new Map<RealCard, Record<Part, { grade: Grade; note: string }>>();

beforeAll(async () => {
  cv = (await loadOpenCv()).cv;
  for (const card of labels.cards) results.set(card, gradeCard(cv, card));

  const mark = { pass: "✓", miss: "✗", "n/a": "–" } as const;
  const lines = labels.cards.map((card) => {
    const r = results.get(card)!;
    const cells = PARTS.map((part) => `${part} ${mark[r[part].grade]} (${r[part].note})`).join("  ");
    return `${card.looks.padEnd(4)} ${`${card.name} [${card.set}]`.padEnd(32)} ${cells}`;
  });
  const total = (part: Part) => {
    const graded = labels.cards.filter((card) => results.get(card)![part].grade !== "n/a");
    return `${part} ${graded.filter((card) => results.get(card)![part].grade === "pass").length}/${graded.length}`;
  };
  console.log(["Real card scorecard", ...lines, PARTS.map(total).join("  ")].join("\n"));
}, 120_000);

describe("real card photos", () => {
  it("every photo in cards.json is on file", () => {
    for (const card of labels.cards) expect(existsSync(join(FIXTURES, card.photo))).toBe(true);
  });

  it.each(labels.cards.map((card) => [`${card.name} (${card.photo})`, card] as const))(
    "%s keeps passing what it passed before",
    (_label, card) => {
      const r = results.get(card)!;
      for (const part of card.expect) expect(`${part}: ${r[part].grade}`).toBe(`${part}: pass`);
    },
  );
});
