/**
 * The rules behind the AI scanner's hands-free loop: when a scan is sure
 * enough to add the card by itself, how many looks it takes at a card it
 * isn't sure about before asking, what a deck run does with a card it never
 * got sure of, and how big a camera frame has to be for the models to read
 * the card.
 *
 * Pure, so the numbers are unit tested and live in one place.
 */

import {
  CONFIDENT_SIMILARITY,
  COUNTED_SIGNALS,
  FOIL_SUGGEST_MIN_CONFIDENCE,
  knobs,
  signalAgrees,
  signalContradicts,
  type RecognitionCandidate,
  type RecognitionResult,
} from "./fuse";
import type { Quad } from "./geometry";
import { CARD_HEIGHT, TEXT_SCALE } from "./model";

/**
 * Auto add threshold. A scan adds its top match to the collection by itself
 * only when fuse.ts calls the ranking `confident` (nothing contradicts the
 * pick, and it leads the runner-up with two of image, name and collector
 * agreeing, or it's the exact printing the collector line names and the name
 * agrees) AND the top pick's fused score is at least this.
 *
 * `confident` is the real decision. The score floor is a backstop that
 * almost never bites: a confident pick normally scores well over it (an
 * image match alone needs 0.8 similarity to be confident, and the name and
 * collector bonuses add on top). It's here so there's one knob to turn if
 * real scans show confident picks that are wrong.
 */
export const AUTO_ADD_MIN_SCORE = CONFIDENT_SIMILARITY;

/**
 * Looks at one card before giving up on being sure: the first scan plus up
 * to two more bursts while it sits there. After that the matches list is
 * shown for a manual pick.
 */
export const MAX_SCAN_ATTEMPTS = 3;

/** The top pick if this result is sure enough to add on its own, else null. */
export function sureMatch(result: RecognitionResult | null): RecognitionCandidate | null {
  const top = result?.candidates[0];
  if (!result?.confident || !top) return null;
  return top.score >= AUTO_ADD_MIN_SCORE ? top : null;
}

/**
 * What to do with a card once its looks are used up and none was sure,
 * judged on the best look (see the guess and no idea bars in
 * scoringConfig.ts). Used by a deck run, and by plain scanning when scans
 * wait in the review list:
 *  - sure: add it, like any sure scan.
 *  - guess: add it anyway, marked so the user can fix it. Tier "prettySure"
 *    when every look picked this same card (house rule 10 on issue 119),
 *    "guess" when only the guess bar says so.
 *  - unsure: the check later pile (or the pick list), as before.
 *  - noIdea: the same, marked as no idea.
 */
export type GuessTier = "prettySure" | "guess";
export type RunVerdict =
  | { kind: "sure"; pick: RecognitionCandidate }
  | { kind: "guess"; pick: RecognitionCandidate; tier: GuessTier }
  | { kind: "unsure" }
  | { kind: "noIdea" };

export function runVerdict(
  result: RecognitionResult | null,
  options: { looksAgree?: boolean } = {},
): RunVerdict {
  const sure = sureMatch(result);
  if (sure) return { kind: "sure", pick: sure };
  const top = result?.candidates[0];
  if (!top || top.score < knobs.NO_IDEA_SCORE) return { kind: "noIdea" };

  // Same veto as sure: anything read clearly that says it's another card.
  if (top.signals.some(signalContradicts)) return { kind: "unsure" };
  if (options.looksAgree) return { kind: "guess", pick: top, tier: "prettySure" };
  const runnerUp = result.candidates[1];
  const margin = runnerUp ? top.score - runnerUp.score : Infinity;
  const agreeing = new Set(
    top.signals.filter((e) => COUNTED_SIGNALS.includes(e.signal) && signalAgrees(e)).map((e) => e.signal),
  );
  const good =
    top.score >= knobs.GUESS_MIN_SCORE && margin >= knobs.GUESS_MARGIN && agreeing.size >= knobs.GUESS_SIGNALS;
  return good ? { kind: "guess", pick: top, tier: "guess" } : { kind: "unsure" };
}

/**
 * Whether every look at a card picked the same top card: at least
 * MAX_SCAN_ATTEMPTS looks, all naming the same card id (null for a look
 * that found nothing, which never agrees).
 */
export function looksAgree(topIds: readonly (string | null)[]): boolean {
  const [first] = topIds;
  return topIds.length >= MAX_SCAN_ATTEMPTS && !!first && topIds.every((id) => id === first);
}

/**
 * The finish a scanned card goes in: nonfoil, unless the scanner suggests
 * another finish and is more than FOIL_SUGGEST_MIN_CONFIDENCE sure of it.
 * A printing that doesn't come in nonfoil goes in its first finish.
 */
export function stagedFinish(
  suggested: { finish: string; confidence: number } | null,
  finishes: readonly string[] | null,
): string {
  if (suggested && suggested.finish !== "nonfoil" && suggested.confidence > FOIL_SUGGEST_MIN_CONFIDENCE) {
    return suggested.finish;
  }
  if (!finishes || finishes.length === 0 || finishes.includes("nonfoil")) return "nonfoil";
  return finishes[0] ?? "nonfoil";
}

/**
 * Of several unsure looks at the same card, the one to show: the one whose
 * top pick scored best. Results with no candidates lose to any with some.
 */
export function bestOf<T extends { result: RecognitionResult | null }>(a: T | null, b: T): T {
  const score = (entry: T | null) => entry?.result?.candidates[0]?.score ?? -Infinity;
  return a && score(a) >= score(b) ? a : b;
}

/**
 * Longest side capture frames are scaled to when no card is in view (the
 * Scan now fallback) or the card is small in the frame. What a 1080p camera
 * gives: the text reader wants every pixel of the card it can get (see
 * TEXT_SCALE), and only the sharpest few frames of a burst are held.
 */
export const CAPTURE_MAX_SIDE = 1920;

/**
 * Never go below this: the corner model looks at a 640x640 input, so a
 * smaller frame would only be upscaled again before detection.
 */
export const CAPTURE_MIN_SIDE = 640;

/**
 * How much bigger than the flattened card (CARD_HEIGHT, 680 px) the card
 * should be in the frame. Some room for the card moving a little closer or
 * further between the live frame and the burst, and for the warp's bilinear
 * sampling, which reads small text best when it isn't shrinking much.
 */
export const CAPTURE_CARD_HEADROOM = 1.25;

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * The longest side to scale a capture frame to, given where the card was in
 * the last live frame (in that frame's pixels).
 *
 * The embedder sees the card warped to 488x680; the text reader sees it
 * warped TEXT_SCALE times bigger, so small print keeps its pixels. Frame
 * pixels past what puts the card at about CARD_HEIGHT * TEXT_SCALE *
 * CAPTURE_CARD_HEADROOM tall add nothing to that, and since the warp doesn't
 * filter when it shrinks, a much bigger card actually reads worse. So a card
 * held close is captured from a smaller frame, and a small card keeps the
 * full CAPTURE_MAX_SIDE.
 */
export function captureMaxSide(quad: Quad | null, frameWidth: number, frameHeight: number): number {
  const longSide = Math.max(frameWidth, frameHeight);
  if (!quad || longSide <= 0) return CAPTURE_MAX_SIDE;
  const [tl, tr, br, bl] = quad;
  const across = (distance(tl, tr) + distance(bl, br)) / 2;
  const down = (distance(tl, bl) + distance(tr, br)) / 2;
  const cardLong = Math.max(across, down);
  if (!(cardLong > 0)) return CAPTURE_MAX_SIDE;
  const wanted = Math.ceil((longSide * CARD_HEIGHT * TEXT_SCALE * CAPTURE_CARD_HEADROOM) / cardLong);
  return Math.min(CAPTURE_MAX_SIDE, Math.max(CAPTURE_MIN_SIDE, wanted));
}
