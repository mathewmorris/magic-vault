"use client";

/**
 * The AI scanner's engine: loads the card detector, the image embedder and
 * the OCR worker on first use, and turns a burst of camera frames into a
 * ranked list of printings.
 *
 * Loading downloads the models (about 12 MB, cached by the browser after the
 * first time), so it only starts when `load()` is called. The detector and
 * embedder are required; OCR is a bonus, so if Tesseract fails to start the
 * scanner carries on with the image match alone.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "~/utils/api";
import type { ScanCard, ScanMatchResult } from "~/server/api/routers/scan";
import type { RecognitionResult } from "../fuse";
import { EMBED_MODEL, POSE_MODEL } from "../model";
import { createCardOcr, type CardOcr, type CardOcrResult } from "../ocr";
import { recognizeOriented, type OrientedMatchInput, type Orientation, type SetSymbolOutcome } from "../orientation";
import { rotate180, rotateImage } from "../geometry";
import { readUpright, type UprightRead } from "../upright";
import type { RgbaImage } from "../preprocess";
import { createCardDetector, type CardDetector, type Detection } from "./detector";
import { createEmbedder, embedBurst, type Embedder } from "./embedder";
import { captureCard, type CardCapture } from "./pipeline";
import { cardPictureEmbedding } from "./cardImages";
import { loadSetSymbols } from "./setSymbols";

export type LoadState =
  | { status: "idle" }
  | {
      status: "loading";
      progress: number;
      /** What hasn't finished yet, in plain words, so a stall shows where it is. */
      waitingOn: string[];
    }
  | { status: "ready"; ocr: boolean; detectorKinds: ("pose" | "opencv")[] }
  | { status: "failed"; error: string };

export type RecognitionOutcome = {
  capture: CardCapture | null;
  ocr: CardOcrResult | null;
  server: ScanMatchResult | null;
  result: RecognitionResult | null;
  /**
   * Clockwise quarter turns applied to the flattened crop (capture.best) to
   * get the result, null with no capture. See ../orientation.ts.
   */
  orientation: Orientation | null;
  /** Every orientation embedded for this scan, upright first. */
  orientationsTried: Orientation[];
  /** capture.best turned to `orientation`: what OCR read. */
  orientedCard: RgbaImage | null;
  /** The set symbol read off the card and each candidate set's fit; null when none was read. */
  setSymbol: SetSymbolOutcome | null;
  /**
   * Which way up the picture looked before anything was read (../upright.ts).
   * When it looked upside down the capture was turned round first, so
   * `capture` and `orientation` are already the turned card's.
   */
  upright: UprightRead | null;
  /** Time spent in each step, in ms, and how many times each ran. */
  timings: StepTimings;
};

export type StepName = "find" | "read" | "embed" | "match" | "symbol" | "pictures";
export type StepTimings = Partial<Record<StepName, { ms: number; calls: number }>>;

/** Wrap an async step so its time adds up in `timings`. */
function timed<A extends unknown[], R>(timings: StepTimings, step: StepName, run: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    const start = performance.now();
    try {
      return await run(...args);
    } finally {
      const entry = (timings[step] ??= { ms: 0, calls: 0 });
      entry.ms += performance.now() - start;
      entry.calls += 1;
    }
  };
}

/** An error's message, or what was thrown when it isn't an Error (wasm aborts throw strings and numbers). */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name || "The card scanner didn't load.";
  if (typeof error === "string" && error) return error;
  if (error === undefined || error === null) return "The card scanner didn't load.";
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

/** Put which part failed in front of its error, so the reason says where it broke. */
function named<T>(part: string, promise: Promise<T>): Promise<T> {
  return promise.catch((error: unknown) => {
    throw new Error(`${part}: ${errorText(error)}`, { cause: error });
  });
}

function settle<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  return promise.then(
    (value) => ({ status: "fulfilled", value }),
    (reason: unknown) => ({ status: "rejected", reason }),
  );
}

type Engine = { detector: CardDetector; embedder: Embedder; ocr: CardOcr | null };

/** How many image matches to ask the server for. */
export const MATCH_LIMIT = 20;

export function useCardRecognizer() {
  const utils = api.useUtils();
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const engineRef = useRef<Engine | null>(null);
  const loadingRef = useRef<Promise<boolean> | null>(null);
  // Bumped on unmount (and on React's dev-mode remount), so a load that
  // finishes after it can tell its result is no longer wanted.
  const generationRef = useRef(0);

  const load = useCallback((): Promise<boolean> => {
    if (engineRef.current) return Promise.resolve(true);
    if (loadingRef.current) return loadingRef.current;
    const generation = generationRef.current;
    const stale = () => generationRef.current !== generation;

    /**
     * One try at loading all three parts. All at once is quicker; one at a
     * time needs less memory at its peak, which is what a phone runs out of.
     */
    const attempt = async (oneAtATime: boolean): Promise<boolean> => {
      // Three parts; OCR reports its own download progress.
      const parts = { detector: 0, embedder: 0, ocr: 0 };
      const report = () => {
        if (stale()) return;
        const waitingOn = [
          parts.detector < 1 ? "card finder" : null,
          parts.embedder < 1 ? "card matcher" : null,
          parts.ocr < 1 ? "text reader" : null,
        ].filter((part): part is string => part !== null);
        setState({ status: "loading", progress: (parts.detector + parts.embedder + parts.ocr) / 3, waitingOn });
      };
      report();

      const startDetector = () =>
        named("card finder", createCardDetector({ pose: POSE_MODEL, useOpenCv: true })).then((d) => {
          parts.detector = 1;
          report();
          return d;
        });
      const startEmbedder = () =>
        named("card matcher", createEmbedder(EMBED_MODEL)).then((e) => {
          parts.embedder = 1;
          report();
          return e;
        });
      const startOcr = () =>
        createCardOcr((progress) => {
          parts.ocr = progress;
          report();
        }).catch((error: unknown) => {
          console.error("OCR failed to start; scanning by image only", error);
          parts.ocr = 1;
          report();
          return null;
        });

      let detector: PromiseSettledResult<CardDetector>;
      let embedder: PromiseSettledResult<Embedder>;
      let ocr: PromiseSettledResult<CardOcr | null>;
      if (oneAtATime) {
        detector = await settle(startDetector());
        embedder = await settle(startEmbedder());
        ocr = await settle(startOcr());
      } else {
        [detector, embedder, ocr] = await Promise.allSettled([startDetector(), startEmbedder(), startOcr()]);
      }
      if (detector.status === "rejected" || embedder.status === "rejected") {
        if (detector.status === "fulfilled") detector.value.dispose();
        if (embedder.status === "fulfilled") embedder.value.dispose();
        if (ocr.status === "fulfilled") void ocr.value?.terminate();
        const reason: unknown =
          detector.status === "rejected"
            ? detector.reason
            : (embedder as PromiseRejectedResult).reason;
        throw reason instanceof Error ? reason : new Error("The card scanner didn't load.");
      }
      const engine: Engine = {
        detector: detector.value,
        embedder: embedder.value,
        ocr: ocr.status === "fulfilled" ? ocr.value : null,
      };
      if (stale()) {
        engine.detector.dispose();
        engine.embedder.dispose();
        void engine.ocr?.terminate();
        return false;
      }
      engineRef.current = engine;
      setState({ status: "ready", ocr: engine.ocr !== null, detectorKinds: [...engine.detector.kinds] });
      return true;
    };

    const promise = attempt(false)
      .catch(async (first: unknown) => {
        if (stale()) return false;
        // Try once more, one part at a time, before giving up on this device.
        console.warn("Card scanner failed to load; trying again one part at a time", first);
        try {
          return await attempt(true);
        } catch (second) {
          const a = errorText(first);
          const b = errorText(second);
          throw new Error(a === b ? b : `${b} (first try: ${a})`, { cause: second });
        }
      })
      .catch((error: unknown) => {
        console.error("Card scanner failed to load", error);
        if (stale()) return false;
        loadingRef.current = null;
        setState({ status: "failed", error: errorText(error) });
        return false;
      });

    loadingRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    const generation = generationRef;
    return () => {
      generation.current++;
      const engine = engineRef.current;
      engineRef.current = null;
      loadingRef.current = null;
      engine?.detector.dispose();
      engine?.embedder.dispose();
      void engine?.ocr?.terminate().catch(() => undefined);
    };
  }, []);

  /**
   * The detector runs one frame at a time. Snap mode identifies a card in
   * the background (which runs the detector on each frame of its burst)
   * while the live loop keeps looking for the next card, and the corner
   * model's ONNX session isn't safe to run twice at once. So every detector
   * call waits its turn here: the live loop waits for one frame at most.
   */
  const detectorTurnRef = useRef<Promise<unknown>>(Promise.resolve());
  const detectInTurn = useCallback((detector: CardDetector, frame: RgbaImage): Promise<Detection | null> => {
    const run = detectorTurnRef.current.then(() => detector.detect(frame));
    detectorTurnRef.current = run.catch(() => undefined);
    return run;
  }, []);

  /** Find the card in one live frame, or null (also null until loaded). */
  const detect = useCallback(
    async (frame: RgbaImage): Promise<Detection | null> => {
      const engine = engineRef.current;
      if (!engine) return null;
      return detectInTurn(engine.detector, frame);
    },
    [detectInTurn],
  );

  /**
   * Burst of frames -> flat card -> embedding + OCR -> server match ->
   * ranking, turning the card round first when upright doesn't match well
   * (see ../orientation.ts).
   */
  const recognize = useCallback(
    async (
      frames: RgbaImage[],
      options: {
        allowGuideFallback: boolean;
        /** False when the server has no card pictures indexed (see ../orientation.ts). */
        imageIndex?: boolean;
      },
    ): Promise<RecognitionOutcome> => {
      const engine = engineRef.current;
      if (!engine) throw new Error("The card scanner isn't loaded yet");

      const detector: CardDetector = {
        kinds: engine.detector.kinds,
        detect: (frame) => detectInTurn(engine.detector, frame),
        dispose: () => engine.detector.dispose(),
      };
      const timings: StepTimings = {};
      const found = await timed(timings, "find", captureCard)(frames, detector, {
        allowGuideFallback: options.allowGuideFallback,
      });
      // Turn an upside-down card round before reading it, so the text reader
      // gets it the right way up first time and the preview shows it upright.
      const upright = found ? readUpright(found.best) : null;
      const capture =
        found && upright?.turn === 180
          ? {
              ...found,
              cards: found.cards.map(rotate180),
              best: rotate180(found.best),
              loose: rotate180(found.loose),
              text: rotate180(found.text),
            }
          : found;
      if (!capture) {
        return {
          capture: null,
          ocr: null,
          server: null,
          result: null,
          orientation: null,
          orientationsTried: [],
          orientedCard: null,
          setSymbol: null,
          upright: null,
          timings,
        };
      }

      const ocr = engine.ocr;
      const oriented = await recognizeOriented(
        { cards: capture.cards, best: capture.best, quad: capture.detection.quad },
        {
          embedBurst: timed(timings, "embed", (cards: RgbaImage[]) => embedBurst(engine.embedder, cards)),
          embed: timed(timings, "embed", (card: RgbaImage) => engine.embedder.embed(card)),
          // The bottom line's small print is read from the bigger copy.
          ocr: timed(timings, "read", (card: RgbaImage, orientation: Orientation) =>
            ocr
              ? ocr
                  .read(card, rotateImage(capture.loose, orientation), rotateImage(capture.text, orientation))
                  .catch((error: unknown) => {
                  console.error("OCR failed for this card", error);
                  return null;
                })
              : Promise.resolve(null),
          ),
          match: timed(timings, "match", ({ embedding, alternates, printing }: OrientedMatchInput) =>
            utils.scan.match.fetch({
              embedding,
              ...(alternates ? { alternates } : {}),
              modelId: EMBED_MODEL.id,
              limit: MATCH_LIMIT,
              printing,
            }),
          ),
          setSymbols: timed(timings, "symbol", loadSetSymbols),
          cardPicture: timed(timings, "pictures", (card: ScanCard, face: number) =>
            cardPictureEmbedding(card, face, (image) => engine.embedder.embed(image)),
          ),
          imageIndex: options.imageIndex ?? true,
        },
      );
      return {
        capture,
        ocr: oriented.ocr,
        server: oriented.server,
        result: oriented.result,
        orientation: oriented.orientation,
        orientationsTried: oriented.orientationsTried,
        orientedCard: oriented.card,
        setSymbol: oriented.setSymbol ?? null,
        upright,
        timings,
      };
    },
    [utils, detectInTurn],
  );

  return { state, load, detect, recognize };
}

export type CardRecognizer = ReturnType<typeof useCardRecognizer>;
