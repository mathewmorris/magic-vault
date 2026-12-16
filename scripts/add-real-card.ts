/**
 * Add one of your own card photos to the scanner's scorecard
 * (src/utils/recognition/__fixtures__/real-cards, scored by
 * realCards.scorecard.test.ts).
 *
 *   npm run scan:add-card -- photo.jpg --name "Wood Elves" --set khc --number 254 \
 *     --looks bad --trouble "glare,blue sleeve" [--corners x,y,x,y,x,y,x,y] [--upside-down]
 *
 * The repo is public, so only the card and a thin margin around it are kept,
 * shrunk to at most 900 px on its long side. The original photo isn't copied.
 * Without --corners, OpenCV guesses them; check the guess by eye, since the
 * scorecard grades the scanner against them.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import sharp from "sharp";

import { opencvDetect } from "../src/utils/recognition/browser/detector";
import { loadOpenCv } from "../src/utils/recognition/browser/opencv";
import { orderCorners, type Quad } from "../src/utils/recognition/geometry";

const DIR = join(__dirname, "../src/utils/recognition/__fixtures__/real-cards");
const LONG_SIDE = 900;
const MARGIN = 0.12;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const photo = process.argv[2];
  const name = arg("name");
  const set = arg("set")?.toLowerCase();
  if (!photo || photo.startsWith("--") || !name || !set) {
    console.error('Usage: npm run scan:add-card -- <photo> --name "Card Name" --set abc [--number 12] [--looks good|bad] [--trouble "glare,blur"] [--corners x,y,...] [--upside-down]');
    process.exit(1);
  }

  const { data, info } = await sharp(photo).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const image = { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };

  let quad: Quad;
  let guessed = false;
  const given = arg("corners")?.split(",").map(Number);
  if (given) {
    if (given.length !== 8 || given.some((n) => !Number.isFinite(n))) throw new Error("--corners needs 8 numbers");
    quad = orderCorners([0, 2, 4, 6].map((i) => ({ x: given[i]!, y: given[i + 1]! })));
  } else {
    const found = opencvDetect((await loadOpenCv()).cv, image);
    if (!found) throw new Error("OpenCV found no card; pass --corners");
    quad = found.quad;
    guessed = true;
  }

  const height = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
  const pad = height * MARGIN;
  const left = Math.max(0, Math.floor(Math.min(...quad.map((p) => p.x)) - pad));
  const top = Math.max(0, Math.floor(Math.min(...quad.map((p) => p.y)) - pad));
  const right = Math.min(info.width, Math.ceil(Math.max(...quad.map((p) => p.x)) + pad));
  const bottom = Math.min(info.height, Math.ceil(Math.max(...quad.map((p) => p.y)) + pad));
  const scale = Math.min(1, LONG_SIDE / Math.max(right - left, bottom - top));

  const file = `${basename(photo, extname(photo)).replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`;
  await sharp(photo)
    .rotate()
    .extract({ left, top, width: right - left, height: bottom - top })
    .resize(Math.round((right - left) * scale), Math.round((bottom - top) * scale))
    .removeAlpha()
    .png({ palette: false })
    .toFile(join(DIR, file));

  const labelsPath = join(DIR, "cards.json");
  const labels = JSON.parse(readFileSync(labelsPath, "utf8")) as { cards: Record<string, unknown>[] };
  labels.cards.push({
    photo: `real-cards/${file}`,
    name,
    set,
    number: arg("number") ?? null,
    looks: arg("looks") === "bad" ? "bad" : "good",
    trouble: (arg("trouble") ?? "").split(",").map((t) => t.trim()).filter(Boolean),
    card: quad.flatMap((p) => [Math.round((p.x - left) * scale), Math.round((p.y - top) * scale)]),
    ...(process.argv.includes("--upside-down") ? { upsideDown: true } : {}),
    expect: [],
  });
  // Keep short lists (corners, trouble, expect) on one line, as the file is written by hand too.
  const json = JSON.stringify(labels, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s+\]/g, (_m, inner: string) => `[${inner.replace(/,\n\s+/g, ", ")}]`);
  writeFileSync(labelsPath, `${json}\n`);
  console.log(`Added ${name} [${set}] as real-cards/${file}${guessed ? " (corners guessed by OpenCV, check them)" : ""}.`);
  console.log("Run the scorecard, then list what passes in its expect: npx jest realCards.scorecard");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
