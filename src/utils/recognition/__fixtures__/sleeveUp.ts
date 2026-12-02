/**
 * Put a card from a real frame into a pretend sleeve, for tests: paint a
 * ring just outside the card's outline, the way a clear or black sleeve
 * shows, with glare streaks across it.
 */
import { applyHomography, homography, type Quad } from "../geometry";
import type { RgbaImage } from "../preprocess";

const unit: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export type SleeveStyle = {
  /** How far the sleeve sticks out past the card, in millimetres (card 63 x 88). */
  mm: number;
  /** "clear" tints what's under the plastic a little; "black" paints it dark. */
  kind: "clear" | "black";
  /** Glare streaks: blown-out white lines across the sleeve, as fractions along the card's top and right edges. */
  glare?: number[];
  /** Repaint the table outside the sleeve this colour (a dark mat, say). */
  table?: [number, number, number];
};

/** The sleeve's outline in the frame, and a copy of the frame with the sleeve painted on. */
export function sleeveUp(frame: RgbaImage, card: Quad, style: SleeveStyle): { frame: RgbaImage; sleeve: Quad } {
  const a = style.mm / 63;
  const b = style.mm / 88;
  const toFrame = homography(unit, card);
  const toUnit = homography(card, unit);
  const sleeve = [
    { x: -a, y: -b },
    { x: 1 + a, y: -b },
    { x: 1 + a, y: 1 + b },
    { x: -a, y: 1 + b },
  ].map((p) => applyHomography(toFrame, p)) as Quad;
  const data = new Uint8ClampedArray(frame.data);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const u = applyHomography(toUnit, { x: x + 0.5, y: y + 0.5 });
      const inSleeve = u.x >= -a && u.x <= 1 + a && u.y >= -b && u.y <= 1 + b;
      const inCard = u.x >= 0 && u.x <= 1 && u.y >= 0 && u.y <= 1;
      const i = (y * frame.width + x) * 4;
      if (!inSleeve) {
        if (style.table) for (let c = 0; c < 3; c++) data[i + c] = style.table[c]!;
        continue;
      }
      if (!inCard) {
        if (style.kind === "black") {
          data[i] = 18;
          data[i + 1] = 18;
          data[i + 2] = 20;
        } else {
          // What's under clear plastic: a shade greyer.
          for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c]! * 0.94 + 4);
        }
        // The plastic's own edge: a faint line right at the sleeve's outline.
        const edge = Math.min(u.x + a, 1 + a - u.x, (u.y + b) * (a / b), (1 + b - u.y) * (a / b));
        if (edge < 0.003) for (let c = 0; c < 3; c++) data[i + c] = style.kind === "black" ? 60 : 170;
      }
      // Glare: thin diagonal streaks of blown-out white over the sleeve and card.
      for (const g of style.glare ?? []) {
        if (Math.abs(u.x - u.y * 0.6 - g) < 0.006) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
        }
      }
    }
  }
  return { frame: { width: frame.width, height: frame.height, data }, sleeve };
}

/** A copy of the frame with the card's outermost band painted light, like a white-bordered card. */
export function whiteBorder(frame: RgbaImage, card: Quad, width = 0.035): RgbaImage {
  const toUnit = homography(card, unit);
  const data = new Uint8ClampedArray(frame.data);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const u = applyHomography(toUnit, { x: x + 0.5, y: y + 0.5 });
      const inCard = u.x >= 0 && u.x <= 1 && u.y >= 0 && u.y <= 1;
      const inner = u.x >= width && u.x <= 1 - width && u.y >= width && u.y <= 1 - width;
      if (!inCard || inner) continue;
      const i = (y * frame.width + x) * 4;
      data[i] = 226;
      data[i + 1] = 224;
      data[i + 2] = 218;
    }
  }
  return { width: frame.width, height: frame.height, data };
}
