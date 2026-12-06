/**
 * OCR for a flattened card: the name off the title bar and the collector
 * info off the bottom left. Browser only (tesseract.js runs in a Web Worker).
 *
 * One Tesseract worker is shared for both reads and for every scan, the same
 * as the title-only flow on /scan; reads are queued so parameter changes for
 * one read can't leak into another running at the same time.
 *
 * The crop math and the text clean-up are pure and unit tested; the canvas
 * and worker calls are a thin layer on top.
 */

import type { Worker as TesseractWorker } from "tesseract.js";
import { extractCardName } from "~/utils/scan/cleanOcrText";
import { releaseCanvas, rgbaToCanvas } from "./browser/frame";
import { CARD_REGIONS, LOOSE_REGIONS, regionRect, type CardRegion } from "./cardRegions";
import {
  isEmptyBottomLine,
  isEmptyCollectorInfo,
  parseBottomLine,
  parseCollectorInfo,
  type BottomLineInfo,
  type CollectorInfo,
} from "./collectorLine";
import { parseTypeLine, type TypeLineRead } from "./printingCues";
import type { RgbaImage } from "./preprocess";

export type CropPlan = {
  /** Source rectangle in the card image. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Size of the upscaled crop handed to Tesseract. */
  width: number;
  height: number;
  scale: number;
};

export type CropOptions = { minScale?: number; maxScale?: number; targetWidth?: number };

/**
 * Where to crop a region from a card image and how big to draw it. Small
 * text reads much better upscaled, so the crop is scaled to about
 * targetWidth pixels wide, but never less than minScale or more than
 * maxScale times.
 */
export function planCrop(
  region: CardRegion,
  cardWidth: number,
  cardHeight: number,
  { minScale = 2, maxScale = 3, targetWidth = 1200 }: CropOptions = {},
): CropPlan {
  const rect = regionRect(region, cardWidth, cardHeight);
  const wanted = rect.width > 0 ? targetWidth / rect.width : maxScale;
  const scale = Math.min(maxScale, Math.max(minScale, wanted));
  return {
    sx: rect.x,
    sy: rect.y,
    sw: rect.width,
    sh: rect.height,
    width: Math.max(1, Math.round(rect.width * scale)),
    height: Math.max(1, Math.round(rect.height * scale)),
    scale,
  };
}

/**
 * Characters the collector block can contain: digits, upper case set and
 * language codes and rarity letters, the slash, the bullet (and what it's
 * often read as), and the lower case and symbol suffixes on promo numbers.
 * The artist's name shares the line but doesn't matter.
 */
export const COLLECTOR_WHITELIST =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/•*-.abcdeps★†";

export type CardOcrResult = {
  name: string | null;
  collector: CollectorInfo | null;
  /** The bottom line of an older card, read when the collector block named no set. */
  bottom?: BottomLineInfo | null;
  /** The type line's words, see ./printingCues.ts. */
  typeLine?: TypeLineRead | null;
  rawTitle: string;
  rawCollector: string;
  rawBottom?: string;
  rawTypeLine?: string;
};

/** Turn raw Tesseract text into a name and collector info. */
export function interpretOcr(
  rawTitle: string,
  rawCollector: string,
  rawBottom?: string,
  rawTypeLine?: string,
): CardOcrResult {
  const name = extractCardName(rawTitle) || null;
  const info = parseCollectorInfo(rawCollector);
  const result: CardOcrResult = {
    name,
    collector: isEmptyCollectorInfo(info) ? null : info,
    rawTitle,
    rawCollector,
    ...(rawTypeLine === undefined ? {} : { typeLine: parseTypeLine(rawTypeLine), rawTypeLine }),
  };
  if (rawBottom === undefined) return result;
  const bottom = parseBottomLine(rawBottom);
  return { ...result, bottom: isEmptyBottomLine(bottom) ? null : bottom, rawBottom };
}

export type CardOcr = {
  /**
   * Read the name and collector info off a flattened card. `loose` is the
   * same card warped with some margin (CardCapture.loose, turned the same
   * way); when the tight read misses the name or the collector info, the
   * wider bands of `loose` are read for whatever's missing. `text` is the
   * same card warped bigger (CardCapture.text, turned the same way), for the
   * tiny copyright line on older cards.
   */
  read(card: RgbaImage, loose?: RgbaImage, text?: RgbaImage): Promise<CardOcrResult>;
  terminate(): Promise<void>;
};

/**
 * Otsu's threshold for 0-255 grey levels: the cut that best splits them into
 * two groups (text and background).
 */
export function otsuThreshold(grey: ArrayLike<number>): number {
  const histogram = new Array<number>(256).fill(0);
  for (const value of Array.from(grey)) histogram[Math.max(0, Math.min(255, Math.round(value)))]!++;
  const total = grey.length;
  let sumAll = 0;
  for (let v = 0; v < 256; v++) sumAll += v * histogram[v]!;
  let below = 0;
  let sumBelow = 0;
  let best = 0;
  let threshold = 127;
  for (let v = 0; v < 256; v++) {
    below += histogram[v]!;
    if (below === 0) continue;
    const above = total - below;
    if (above === 0) break;
    sumBelow += v * histogram[v]!;
    const meanBelow = sumBelow / below;
    const meanAbove = (sumAll - sumBelow) / above;
    const between = below * above * (meanBelow - meanAbove) ** 2;
    if (between > best) {
      best = between;
      threshold = v;
    }
  }
  return threshold;
}

/**
 * Black where the RGBA pixel is darker than the Otsu cut, white elsewhere.
 * Card text is near black; a textured or coloured frame behind it (the red
 * stone of an older card) lands on the white side, so the reader sees only
 * the letters.
 */
export function binarizeRgba(pixels: Uint8ClampedArray): void {
  const grey = new Uint8Array(pixels.length / 4);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = Math.round(0.299 * pixels[i * 4]! + 0.587 * pixels[i * 4 + 1]! + 0.114 * pixels[i * 4 + 2]!);
  }
  const cut = otsuThreshold(grey);
  for (let i = 0; i < grey.length; i++) {
    const value = grey[i]! <= cut ? 0 : 255;
    pixels[i * 4] = pixels[i * 4 + 1] = pixels[i * 4 + 2] = value;
    pixels[i * 4 + 3] = 255;
  }
}

/** Below this Tesseract confidence (0-100) a name read is tried again on black-and-white text. */
export const TITLE_RETRY_CONFIDENCE = 70;

function cropForOcr(source: HTMLCanvasElement, plan: CropPlan, blackAndWhite = false): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is not available");
  // Not every browser supports canvas filters; it's fine if this is ignored.
  ctx.filter = "grayscale(1) contrast(1.4)";
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, plan.width, plan.height);
  if (blackAndWhite) {
    ctx.filter = "none";
    const image = ctx.getImageData(0, 0, plan.width, plan.height);
    binarizeRgba(image.data);
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

/**
 * Start the shared Tesseract worker. onProgress gets 0..1 while the
 * language data downloads (only slow the first time; it's cached after).
 */
export async function createCardOcr(onProgress?: (progress: number) => void): Promise<CardOcr> {
  // Loaded on demand so tesseract.js stays out of the initial page bundle.
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  const worker: TesseractWorker = await createWorker("eng", OEM.LSTM_ONLY, {
    logger: (message) => {
      if (message.status === "loading language traineddata") onProgress?.(message.progress);
    },
  });
  onProgress?.(1);

  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  const recognize = async (
    canvas: HTMLCanvasElement,
    mode: (typeof PSM)[keyof typeof PSM],
    whitelist: string,
  ) => {
    try {
      await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: whitelist });
      const { data } = await worker.recognize(canvas);
      return data.text;
    } finally {
      releaseCanvas(canvas); // each crop is read once (see releaseCanvas)
    }
  };
  const recognizeScored = async (canvas: HTMLCanvasElement, mode: (typeof PSM)[keyof typeof PSM]) => {
    try {
      await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: "" });
      const { data } = await worker.recognize(canvas);
      return { text: data.text, confidence: data.confidence };
    } finally {
      releaseCanvas(canvas);
    }
  };

  return {
    read: (card, loose, text) =>
      enqueue(async () => {
        // Full-size copies of the card, freed when the read is done.
        const sources: HTMLCanvasElement[] = [];
        const toCanvas = (image: RgbaImage) => {
          const canvas = rgbaToCanvas(image);
          sources.push(canvas);
          return canvas;
        };
        try {
          return await readCard();
        } finally {
          sources.forEach(releaseCanvas);
        }

        async function readCard() {
          const source = toCanvas(card);
          const plan = (region: CardRegion) => planCrop(region, card.width, card.height);

          // The name: each title band in colour first, then in black and white
          // when that read was missing or unsure. The surest name-like read wins.
          let title = { text: "", confidence: -1 };
          let firstRaw: string | null = null;
          const tryTitle = async (region: CardRegion, blackAndWhite: boolean) => {
            const read = await recognizeScored(cropForOcr(source, plan(region), blackAndWhite), PSM.SINGLE_LINE);
            firstRaw ??= read.text;
            if (extractCardName(read.text) && read.confidence > title.confidence) title = read;
          };
          const sure = () => title.confidence >= TITLE_RETRY_CONFIDENCE;
          await tryTitle(CARD_REGIONS.title, false);
          if (!sure()) await tryTitle(CARD_REGIONS.title, true);
          // Nothing sure on a modern title bar: maybe it's an old frame.
          if (!sure()) await tryTitle(CARD_REGIONS.titleOldFrame, false);
          if (!sure()) await tryTitle(CARD_REGIONS.titleOldFrame, true);
          // Keep the first raw read for the debug view when nothing looked like a name.
          let rawTitle = title.confidence >= 0 ? title.text : (firstRaw ?? "");
          let rawCollector = await recognize(
            cropForOcr(source, plan(CARD_REGIONS.collector)),
            PSM.SINGLE_BLOCK,
            COLLECTOR_WHITELIST,
          );

          // A corner a little inside the real one cuts text off the tight crop.
          // Read the wider bands of the loose crop for whatever's still missing.
          if (loose) {
            const tight = interpretOcr(rawTitle, rawCollector);
            if (!tight.name || !tight.collector) {
              const looseSource = toCanvas(loose);
              const loosePlan = (region: CardRegion) => planCrop(region, loose.width, loose.height);
              if (!tight.name) {
                // Sparse text: the band holds the name and a strip of art.
                const looseTitle = await recognize(
                  cropForOcr(looseSource, loosePlan(LOOSE_REGIONS.title)),
                  PSM.SPARSE_TEXT,
                  "",
                );
                if (extractCardName(looseTitle)) rawTitle = looseTitle;
              }
              if (!tight.collector) {
                const looseCollector = await recognize(
                  cropForOcr(looseSource, loosePlan(LOOSE_REGIONS.collector)),
                  PSM.SINGLE_BLOCK,
                  COLLECTOR_WHITELIST,
                );
                if (!isEmptyCollectorInfo(parseCollectorInfo(looseCollector))) rawCollector = looseCollector;
              }
            }
          }
          // No set code: an older card (or a missed read). Its bottom line has
          // the copyright year and, from 8th Edition on, the number.
          let rawBottom: string | undefined;
          if (!interpretOcr(rawTitle, rawCollector).collector?.setCode) {
            // The copyright line is tiny: read it from the biggest copy there
            // is, in grey then black and white, and stop at the first read with
            // a year or number in it. The normal card is the last resort.
            const sources = text && text.width > card.width ? [text, card] : [card];
            for (const image of sources) {
              const canvas = image === card ? source : toCanvas(image);
              const bottomPlan = planCrop(CARD_REGIONS.bottomLine, image.width, image.height);
              for (const blackAndWhite of [false, true]) {
                const read = await recognize(cropForOcr(canvas, bottomPlan, blackAndWhite), PSM.SINGLE_LINE, "");
                rawBottom ??= read;
                if (!isEmptyBottomLine(parseBottomLine(read))) {
                  rawBottom = read;
                  break;
                }
              }
              if (rawBottom !== undefined && !isEmptyBottomLine(parseBottomLine(rawBottom))) break;
            }
          }
          // The type line's wording: older printings of a card often read
          // differently from today's types (printingCues.ts).
          const rawTypeLine = await recognize(cropForOcr(source, plan(CARD_REGIONS.typeLine)), PSM.SINGLE_LINE, "");
          return interpretOcr(rawTitle, rawCollector, rawBottom, rawTypeLine);
        }
      }),
    terminate: async () => {
      await worker.terminate();
    },
  };
}
