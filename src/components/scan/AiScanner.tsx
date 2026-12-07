"use client";

/**
 * AI card scanning for /scan (behind the aiScan feature flag). Hands free:
 *
 *   1. While the camera runs, a card detector looks at about 4 frames a
 *      second and the card's outline is drawn over the video.
 *   2. Once the outline holds still, a short burst of frames is taken, the
 *      card is cut out and flattened, and an image model turns it into an
 *      embedding; OCR reads the name and the collector info off the sharpest
 *      frame at the same time.
 *   3. The server finds the closest printings by embedding (and the exact
 *      printing by set + number when OCR read them), and ~/utils/recognition
 *      /fuse ranks everything together.
 *   4. Sure (see sureMatch in ~/utils/recognition/scanLoop): it locks onto
 *      the top match, buzzes, chimes and flashes green, and adds it to the
 *      current collection (when "Auto add when sure" is on and there's a
 *      signed-in user with a collection; otherwise it selects it and waits
 *      for Add). Then it waits for the card to leave the frame, or for a
 *      different card to be put down, before scanning again, so a card
 *      sitting there is never added twice. Undo takes that copy back out;
 *      Rescan does that too and looks at the card again.
 *      Not sure: it looks again, up to MAX_SCAN_ATTEMPTS bursts on the same
 *      card, then shows the matches for a manual pick.
 *   5. Deck run (./DeckRun): a timed run through a whole deck, which builds
 *      a deck as it goes. Sure cards are added even with "Auto add when sure"
 *      off. A card it isn't sure about after its looks is judged once more
 *      (runVerdict): a good guess (or one every look agreed on) is added
 *      and marked as a guess, with a one-tap fix; the rest go into a "check
 *      later" pile instead of the pick list, so the run keeps moving.
 *      With review on (scan.review, the scanReview flag), every add goes on
 *      the review list instead (see useScanCollection) and plain scanning
 *      with auto add guesses the same way, marked in that list.
 *      All of that is deck run v2 (the deckRunV2 flag). With it off, the run
 *      is the one from before (./DeckRunV1): no guesses, no deck, and an
 *      unsure card always goes in the pile.
 *   6. Snap mode (the "Snap mode" switch, for a signed-in user with a
 *      collection; works in a deck run too): taking the picture and working
 *      out the card are split, so you don't hold each card until it's known.
 *      When the outline holds still it takes the same burst as step 2, but
 *      only checks the picture: an outline was found and the text is sharp
 *      enough (TEXT_SHARPNESS_MIN). Blurry: it refocuses and looks again,
 *      as above. Good: it buzzes and flashes green at once, puts the burst
 *      in the queue (~/utils/scan/snapQueue) and goes back to watching, and
 *      waits for that card to leave or be swapped like after a lock. In the
 *      background the queue is identified one card at a time, oldest first:
 *      sure ones are added, unsure ones offer their best guesses in the list
 *      (and go in a deck run's check later pile), and ones with no card found
 *      say to put it back down or find it by hand. The live loop keeps
 *      running meanwhile, but slowed to about once a second
 *      (timing.snapLiveGapMs) so the identifying gets the machine; the
 *      detector takes one frame at a time (see useCardRecognizer), there's a
 *      short rest between snaps, and at most MAX_WAITING_SNAPS wait at once.
 *      Each snap shows how long it took, and the queue its pace.
 *
 * Nothing captured is kept: frames and crops live only for the scan, and the
 * result shows Scryfall's image of the match. Only the embedding and the OCR
 * reads go to the server (scan.match). The debug view alone keeps the last
 * flattened card, to show it. Snap mode keeps each snap's burst only until
 * it's identified, and a small picture of the card for its list, in this
 * tab only; that picture is never sent anywhere.
 *
 * If the models can't load or the server has no image index yet, this calls
 * onUnavailable and the page falls back to the title-OCR scanner.
 */

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "~/components/Button";
import CameraFeed, { type FrameGrabber } from "~/components/CameraFeed";
import ScanMatches, { type MatchOption } from "~/components/scan/ScanMatches";
import { api } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { faceImageUrl, printingDetail } from "~/utils/recognition/display";
import type { RecognitionCandidate } from "~/utils/recognition/fuse";
import {
  logScan,
  markLastUndone,
  markUndone,
  relabelScan,
  scanForLog,
  type ScanForLog,
} from "~/utils/recognition/scanLog";
import { encodeSymbol, SYMBOL_SIZE } from "~/utils/recognition/setSymbol";
import type { SetSymbolOutcome } from "~/utils/recognition/orientation";
import DeckRun, { type DeckRunState, type RunDeck } from "./DeckRun";
import DeckRunV1 from "./DeckRunV1";
import SnapQueue from "./SnapQueue";
import FocusCalibration, { type FocusReading } from "./FocusCalibration";
import ScoringTuner from "./ScoringTuner";
import type { Quad } from "~/utils/recognition/geometry";
import { cardTextSharpness, FocusSampler, quadBounds, regionSharpness } from "~/utils/recognition/focus";
import { cardSignature, SwapWatch } from "~/utils/recognition/cardSignature";
import { warpQuad } from "~/utils/recognition/geometry";
import { knobs } from "~/utils/recognition/scoringConfig";
import { focusAt, refocus } from "~/utils/scan/cameraFocus";
import { AutoCaptureTracker, scaleQuad, type RearmReason } from "~/utils/recognition/liveTracking";
import { CARD_HEIGHT, CARD_WIDTH, EMBED_MODEL } from "~/utils/recognition/model";
import { missSummary, type MissInput } from "~/utils/recognition/missReport";
import {
  MAX_SCAN_ATTEMPTS,
  bestOf,
  captureMaxSide,
  looksAgree,
  runVerdict,
  stagedFinish,
  sureMatch,
  AUTO_ADD_MIN_SCORE,
  type GuessTier,
} from "~/utils/recognition/scanLoop";
import { cardFinishes } from "~/utils/recognition/fuse";
import { applyRunChanges, diffCards } from "~/utils/scan/deckRun";
import { cardDetail } from "~/utils/recognition/cardContent";
import { turnUpright } from "~/utils/recognition/upright";
import { buildSnapTrace } from "~/utils/scan/snapTrace";
import type { Detection } from "~/utils/recognition/browser/detector";
import { canvasToRgba, rgbaToDataUrl } from "~/utils/recognition/browser/frame";
import {
  useCardRecognizer,
  type RecognitionOutcome,
} from "~/utils/recognition/browser/useCardRecognizer";
import type { RgbaImage } from "~/utils/recognition/preprocess";
import { classifyCameraError, type CameraErrorInfo } from "~/utils/scan/cameraError";
import { cardGuideRect } from "~/utils/scan/cardGuide";
import {
  AUTO_ADD_KEY,
  SNAP_KEY,
  SOUND_KEY,
  createLockSignal,
  readToggle,
  saveToggle,
} from "~/utils/scan/lockSignal";
import type { ScanCollection } from "~/utils/scan/useScanCollection";
import {
  MAX_WAITING_SNAPS,
  lastAdded,
  nextQueued,
  previousCardId,
  snapReducer,
  waitingCount,
  type SnapAction,
  type SnapItem,
} from "~/utils/scan/snapQueue";

export type ScannerTiming = {
  /** Time between live detection ticks. */
  tickMs: number;
  /** How long the outline must hold still before a scan. */
  stableMs: number;
  /**
   * Frames handed to the reader per scan, and the gap between samples while
   * waiting for the camera to focus (see ~/utils/recognition/focus).
   */
  burstSize: number;
  burstGapMs: number;
  /** Most frames sampled while waiting for focus before reading anyway. */
  focusMaxSamples: number;
  /**
   * Ticks in a row without a card that mean it was taken away. A little
   * longer than a detector blip, so a card sitting there isn't scanned (and
   * added) again because the outline flickered.
   */
  missesToLeave: number;
  /** How long with no card outline before offering "Scan now". */
  noCardMs: number;
  /** How long the green flash shows. */
  flashMs: number;
  /** Snap mode: while a snap is being worked out, live detection runs at most this often instead of every tick. */
  snapLiveGapMs: number;
  /** Snap mode: rest between working out one snap and the next. */
  snapRestMs: number;
};

export const DEFAULT_TIMING: ScannerTiming = {
  tickMs: 250,
  stableMs: 800,
  burstSize: 3,
  burstGapMs: 100,
  focusMaxSamples: 16,
  missesToLeave: 4,
  noCardMs: 3000,
  flashMs: 700,
  snapLiveGapMs: 1000,
  snapRestMs: 250,
};

/** Longest side of frames for live detection (small is fast). Captures size themselves, see captureMaxSide. */
const LIVE_MAX_SIDE = 640;

/** Blurry looks at one card (refocusing between each) before showing the pick list anyway. */
export const MAX_SOFT_LOOKS = 4;

/**
 * Snap mode's blurry looks before it snaps the sharpest picture anyway. The
 * card is then worked out like any other, but never added on its own: a soft
 * picture's best guess waits for a tap.
 */
export const SNAP_SOFT_LOOKS = 2;

/** The card's text sharpness in this frame, or null if it couldn't be measured. */
function measureText(frame: RgbaImage, quad: Quad): number | null {
  try {
    const score = cardTextSharpness(frame, quad, CARD_WIDTH, CARD_HEIGHT);
    return Number.isFinite(score) ? score : null;
  } catch {
    return null;
  }
}

/** The card's signature in this frame, or null if it couldn't be taken. */
function signatureOf(frame: RgbaImage, quad: Quad): Float32Array | null {
  try {
    return cardSignature(frame, quad);
  } catch {
    return null;
  }
}

type Props = {
  scan: ScanCollection;
  /** Called with a short notice when AI scanning can't run here. */
  /** `reason` is what went wrong, when there's more to say than the notice. */
  onUnavailable: (notice: string, reason?: string) => void;
  timing?: Partial<ScannerTiming>;
  /** Show the debug view. Defaults to the aiScanDebug flag, unless the page asks for the regular view. */
  debug?: boolean;
  /** Deck run v2: good guesses and building a deck. Defaults to the deckRunV2 flag. */
  deckRunV2?: boolean;
};

/**
 * `?view=user` on the scan page hides the debug view where the flag has it on
 * (previews), to see the scanner as regular users do. It can only hide it.
 */
export function userViewRequested(search = typeof window === "undefined" ? "" : window.location.search): boolean {
  return new URLSearchParams(search).get("view") === "user";
}

/** One live detection as the detector reported it, in frame pixels. */
type RawDetection = { quad: Quad; source: Detection["source"]; score: number; fit?: number; sleeve?: Detection["sleeve"] };

/**
 * Why a card in view isn't being snapped right now, shown on screen:
 * "steady" (the outline is still moving), "done" (this card was already
 * taken; it waits for it to leave or be swapped) or null.
 */
type WaitReason = "steady" | "done" | "empty" | null;

const WAIT_TEXT: Record<Exclude<WaitReason, null>, string> = {
  steady: "Hold it still",
  done: "Got this one. Take it away or swap in the next card",
  empty: "No card in that one. Put a card down",
};

/**
 * What's kept of a scan: the reads and the ranking, no pixels (the debug
 * view alone keeps the flattened card, as a data URL).
 */
type KeptScan = Omit<RecognitionOutcome, "capture" | "orientedCard"> & {
  id: number;
  /** A card was found in the burst. */
  found: boolean;
  detection: Detection | null;
  /**
   * How sharp the text was in the sharpest frame (textSharpness, on the flat
   * card), or null when there was no outline to measure it on.
   */
  textSharpness: number | null;
  /** Debug only: the flat card, the loose crop OCR falls back to, the camera frame. */
  flatCard: string | null;
  looseCard: string | null;
  frame: string | null;
};

type Lock = {
  /** The scan it came from. */
  scanId: number;
  option: MatchOption;
  /** This lock added a copy to the collection by itself. */
  autoAdded: boolean;
  /** ...and Undo took it back out. */
  undone: boolean;
  /** Added on a good guess, not sure (a deck run, or with review on). */
  guess?: GuessTier;
};

const CORNER_LABELS = ["TL", "TR", "BR", "BL"] as const;

/**
 * Debug label for corner `i` of a detection (corners come in screen order).
 * Once a scan has worked out which way up the card is, label its real
 * corners: a card held upside down has its top-left at the screen's
 * bottom-right. Sideways turns (90/270) are about a landscape crop, not the
 * corners, so those keep screen order.
 */
export function cornerLabel(i: number, orientation: number | null | undefined): string {
  const shift = orientation === 180 ? 2 : 0;
  return CORNER_LABELS[(i + shift) % 4]!;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const NO_CARD_NOTICE =
  "Couldn't find a card in the picture. Hold it flat inside the frame with some background around it, and try again.";
const NO_LOOK_NOTICE = "Couldn't get a good look at that card. Move it a little, or press Rescan.";

/** Snap mode's thumbnail of each card: a quarter of the flat card. */
const THUMB_WIDTH = CARD_WIDTH / 4;
const THUMB_HEIGHT = CARD_HEIGHT / 4;

/** Times a snap is identified before it's left to check: the same frames give the same answer, so a second go is only for a hiccup. */
const SNAP_TRIES = 2;

/** A small picture of the card as snapped, flattened when the outline is known. */
function snapThumb(frame: RgbaImage, quad: Quad | null): string | null {
  try {
    const full: Quad = [
      { x: 0, y: 0 },
      { x: frame.width, y: 0 },
      { x: frame.width, y: frame.height },
      { x: 0, y: frame.height },
    ];
    return rgbaToDataUrl(warpQuad(frame, quad ?? full, THUMB_WIDTH, THUMB_HEIGHT), "image/jpeg", 0.8);
  } catch {
    return null;
  }
}

/**
 * The snapped card, flat and right side up (../../utils/recognition/upright),
 * and whether there's a card in it at all: a sheet of paper that got an
 * outline has next to no detail inside, so it isn't queued.
 */
function snapPicture(frame: RgbaImage, quad: Quad | null): { thumb: string | null; empty: boolean } {
  if (!quad) return { thumb: snapThumb(frame, null), empty: false };
  try {
    const empty = cardDetail(frame, quad) < knobs.CARD_MIN_DETAIL;
    const flat = turnUpright(warpQuad(frame, quad, THUMB_WIDTH, THUMB_HEIGHT)).card;
    return { thumb: rgbaToDataUrl(flat, "image/jpeg", 0.8), empty };
  } catch {
    return { thumb: null, empty: false };
  }
}

/** How many recent scans keep their reads, for a card picked from the list later. */
const FOR_LOG_KEEP = 100;

/** Training log (debug only): keep a scan's reads, so a card picked for it later is logged too. */
function rememberForLog(memo: Map<number, ScanForLog>, kept: KeptScan, debug: boolean) {
  if (!debug || !kept.result) return;
  memo.set(kept.id, scanForLog(kept, encodeSymbol));
  const oldest = memo.keys().next();
  if (memo.size > FOR_LOG_KEEP && !oldest.done) memo.delete(oldest.value);
}

function keepScan(
  outcome: RecognitionOutcome,
  id: number,
  debug: boolean,
  sharpness: number | null = null,
): KeptScan {
  const { capture } = outcome;
  return {
    textSharpness: sharpness,
    ocr: outcome.ocr,
    server: outcome.server,
    result: outcome.result,
    orientation: outcome.orientation,
    orientationsTried: outcome.orientationsTried,
    setSymbol: outcome.setSymbol,
    upright: outcome.upright,
    timings: outcome.timings,
    id,
    found: capture !== null,
    detection: capture?.detection ?? null,
    flatCard: debug && capture ? rgbaToDataUrl(capture.best) : null,
    looseCard: debug && capture ? rgbaToDataUrl(capture.loose) : null,
    frame: debug && capture ? rgbaToDataUrl(capture.frame, "image/jpeg", 0.85) : null,
  };
}

/** A run with deck run v2 off builds no deck. */
const NO_RUN_DECK: RunDeck = { key: "", id: null, name: "" };

function toOption(candidate: RecognitionCandidate): MatchOption {
  const finishes = cardFinishes(candidate.card);
  return {
    id: candidate.card.id,
    name: candidate.card.name,
    score: Math.min(1, candidate.score),
    imageUrl: faceImageUrl(candidate.card, candidate.face),
    detail: printingDetail(candidate.card) ?? undefined,
    ...(finishes ? { finishes } : {}),
    // Nonfoil unless the scanner is over 85% sure of another finish.
    finish: stagedFinish(candidate.suggestedFinish, finishes),
  };
}

function canAdd(scan: ScanCollection): boolean {
  return scan.auth === "signed-in" && scan.collectionName !== null;
}

/** How many candidates the debug panel breaks down signal by signal. */
const DEBUG_SIGNAL_CANDIDATES = 3;

/** Debug only: each cue the fuser weighed for the top candidates. */
function SignalBreakdown({ candidates }: { candidates: RecognitionCandidate[] }) {
  return (
    <div data-testid="debug-signals" className="flex flex-col gap-2">
      {candidates.map((candidate) => (
        <div key={`${candidate.card.id}:${candidate.face}`} data-testid="debug-candidate">
          <p>
            {candidate.card.name} ({printingDetail(candidate.card) ?? "?"}):{" "}
            <code>{candidate.score.toFixed(3)}</code>, finish{" "}
            <code>
              {candidate.suggestedFinish.finish} {candidate.suggestedFinish.confidence.toFixed(2)}
            </code>{" "}
            ({candidate.suggestedFinish.reason})
          </p>
          <table className="text-left">
            <thead>
              <tr>
                <th className="pr-3 font-normal">signal</th>
                <th className="pr-3 font-normal">agree</th>
                <th className="pr-3 font-normal">quality</th>
                <th className="font-normal">detail</th>
              </tr>
            </thead>
            <tbody>
              {candidate.signals.map((signal, index) => (
                <tr key={`${signal.signal}:${index}`}>
                  <td className="pr-3">{signal.signal}</td>
                  <td className="pr-3">
                    <code>{signal.agreement.toFixed(2)}</code>
                  </td>
                  <td className="pr-3">
                    <code>{signal.quality.toFixed(2)}</code>
                  </td>
                  <td>{signal.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** How many sets the debug panel lists against the symbol read. */
const DEBUG_SYMBOL_SETS = 5;

/** Debug only: the set symbol's outline as read, and how each set's fits. */
function SetSymbolDebug({ symbol }: { symbol: SetSymbolOutcome }) {
  const cells: string[] = [];
  for (let y = 0; y < SYMBOL_SIZE; y++) {
    for (let x = 0; x < SYMBOL_SIZE; x++) if (symbol.mask[y * SYMBOL_SIZE + x]) cells.push(`M${x} ${y}h1v1h-1z`);
  }
  const ranked = Object.entries(symbol.scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, DEBUG_SYMBOL_SETS);
  return (
    <div data-testid="debug-set-symbol" className="flex items-start gap-3">
      <svg
        viewBox={`0 0 ${SYMBOL_SIZE} ${SYMBOL_SIZE}`}
        className="h-16 w-16 shrink-0 rounded bg-white"
        role="img"
        aria-label="Set symbol outline as read off the card"
      >
        <path d={cells.join("")} fill="black" />
      </svg>
      <div>
        <p>
          Set symbol, read at quality <code>{symbol.quality.toFixed(2)}</code> (fits at{" "}
          {knobs.SYMBOL_MATCH}):
        </p>
        <ol className="list-decimal pl-5">
          {ranked.map(([code, score]) => (
            <li key={code}>
              {code.toUpperCase()}: <code>{score.toFixed(3)}</code>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function QuadOverlay({
  frame,
  quad,
  locked,
  raw,
  orientation,
  wait = null,
}: {
  frame: { width: number; height: number };
  quad: Quad | null;
  locked: boolean;
  /** Why it isn't snapping the card in view, if it isn't. */
  wait?: WaitReason;
  /** Which way up the last scan found the card, for the debug labels. */
  orientation?: number | null;
  /** Debug only: the detector's raw output, guide fallback included. */
  raw?: RawDetection | null;
}) {
  const guide = cardGuideRect(frame.width, frame.height);
  const dot = Math.max(4, frame.width / 120);
  const font = Math.max(12, frame.width / 40);
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {quad ? (
        <polygon
          data-testid="card-outline"
          data-locked={locked}
          points={quad.map((p) => `${p.x},${p.y}`).join(" ")}
          fill={locked ? "rgba(34,197,94,0.15)" : "rgba(255,255,255,0.08)"}
          stroke={locked ? "rgb(34,197,94)" : "rgba(255,255,255,0.85)"}
          strokeWidth={Math.max(2, frame.width / 200)}
          strokeLinejoin="round"
        />
      ) : (
        <rect
          x={guide.x}
          y={guide.y}
          width={guide.width}
          height={guide.height}
          rx={guide.width * 0.05}
          fill="none"
          stroke="rgba(255,255,255,0.5)"
          strokeWidth={Math.max(2, frame.width / 300)}
          strokeDasharray={`${frame.width / 40} ${frame.width / 60}`}
        />
      )}
      {raw !== undefined && (
        <g data-testid="debug-overlay">
          {raw?.quad.map((p, i) => (
            <g key={CORNER_LABELS[i]} data-testid="debug-corner">
              <circle cx={p.x} cy={p.y} r={dot} fill="rgb(236,72,153)" />
              <text
                x={p.x + dot * 1.5}
                y={p.y - dot * 1.5}
                fontSize={font}
                fill="rgb(236,72,153)"
                stroke="black"
                strokeWidth={font / 10}
                paintOrder="stroke"
              >
                {cornerLabel(i, orientation)}
              </text>
            </g>
          ))}
          <text
            data-testid="debug-detector"
            x={font / 2}
            y={font * 1.2}
            fontSize={font}
            fill="white"
            stroke="black"
            strokeWidth={font / 10}
            paintOrder="stroke"
          >
            {raw
              ? `${raw.source} ${raw.score.toFixed(2)}${raw.fit !== undefined ? `, shape ${raw.fit.toFixed(2)}` : ""}${
                  raw.sleeve ? `, ${raw.sleeve} sleeve` : ""
                }${
                  locked ? " locked" : ""
                }${wait === "done" ? ", already taken" : ""}`
              : "no card"}
          </text>
        </g>
      )}
      {quad && wait && (
        <text
          data-testid="scan-wait-reason"
          data-reason={wait}
          x={frame.width / 2}
          y={font * 2.6}
          fontSize={font}
          textAnchor="middle"
          fill="white"
          stroke="black"
          strokeWidth={font / 10}
          paintOrder="stroke"
        >
          {WAIT_TEXT[wait]}
        </text>
      )}
    </svg>
  );
}

/** The locked card over the bottom of the video: big name, what happened, Undo and Rescan. */
function LockBanner({
  lock,
  scan,
  onUndo,
  onRescan,
}: {
  lock: Lock;
  scan: ScanCollection;
  onUndo: () => void;
  onRescan: () => void;
}) {
  const { option } = lock;
  let line: React.ReactNode;
  if (lock.undone) {
    line = scan.undoing
      ? "Taking it back out..."
      : scan.undoError
        ? `Couldn't take it back out: ${scan.undoError}`
        : "Took it back out. Pick the right card below, or rescan.";
  } else if (lock.autoAdded) {
    line = scan.adding ? (
      `Adding to ${scan.addsTo ?? "your collection"}...`
    ) : scan.addError ? (
      `Couldn't add it: ${scan.addError}`
    ) : scan.addedName ? (
      <span role="status">
        Added {scan.addedName}
        {scan.addsTo ? ` to ${scan.addsTo}` : ""}.
      </span>
    ) : null;
  } else {
    // Not added by itself (auto add off, or nobody signed in): the matches
    // below have the Add button, or the sign-in prompt, and say when it's added.
    line = scan.addedName ? null : "Got it. Check it below.";
  }

  const showUndo = lock.autoAdded && !lock.undone && !scan.addError;
  return (
    <div
      data-testid="lock-banner"
      className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-black/75 p-3 text-white"
    >
      {option.imageUrl && (
        <Image
          src={option.imageUrl}
          width={56}
          height={78}
          // Scryfall already serves small sizes; skip the optimizer round trip.
          unoptimized
          alt=""
          className="hidden shrink-0 rounded sm:block"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {lock.guess && !lock.undone && (
          <p className="text-xs font-semibold uppercase text-yellow-300" data-testid="locked-guess">
            {lock.guess === "prettySure" ? "Pretty sure" : "Best guess"}
          </p>
        )}
        <p data-testid="locked-name" className="truncate text-2xl font-bold leading-tight sm:text-3xl">
          {option.name}
        </p>
        {option.detail && <p className="text-xs text-gray-700 dark:text-gray-300">{option.detail}</p>}
        {line && <p className="text-sm text-green-700 dark:text-green-300">{line}</p>}
      </div>
      <div className="flex shrink-0 flex-col gap-2">
        {showUndo && (
          <Button type="button" onClick={onUndo} disabled={scan.adding || scan.undoing}>
            Undo
          </Button>
        )}
        {lock.autoAdded && !lock.undone && scan.addError && (
          <Button type="button" onClick={() => void scan.add(option)} disabled={scan.adding}>
            Try again
          </Button>
        )}
        <Button type="button" onClick={onRescan} disabled={scan.adding || scan.undoing}>
          Rescan
        </Button>
      </div>
    </div>
  );
}

export default function AiScanner({
  scan,
  onUnavailable,
  timing: timingOverrides,
  debug = isFeatureEnabled("aiScanDebug") && !userViewRequested(),
  deckRunV2 = isFeatureEnabled("deckRunV2"),
}: Props) {
  const timing = useMemo(() => ({ ...DEFAULT_TIMING, ...timingOverrides }), [timingOverrides]);
  const status = api.scan.status.useQuery(undefined, {
    retry: 1,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const recognizer = useCardRecognizer();
  const { load, detect, recognize } = recognizer;
  const loadState = recognizer.state;

  const [cameraKey, setCameraKey] = useState(0);
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);
  const frameSizeRef = useRef<{ width: number; height: number } | null>(null);
  const grabRef = useRef<FrameGrabber | null>(null);
  const [hasFrames, setHasFrames] = useState(false);

  const [liveQuad, setLiveQuad] = useState<Quad | null>(null);
  const [liveRaw, setLiveRaw] = useState<RawDetection | null>(null);
  const [outlineStill, setOutlineStill] = useState(false);
  const [waitReason, setWaitReason] = useState<WaitReason>(null);
  /** The live outline in video pixels, for sizing the next capture. */
  const lastQuadRef = useRef<Quad | null>(null);
  /** The camera's video track, for focus hints. */
  const trackRef = useRef<MediaStreamTrack | null>(null);
  /** Whether the lens was pointed at the card in view (reset when it's gone). */
  const focusedOnCardRef = useRef(false);
  const [cameraTrack, setCameraTrack] = useState<MediaStreamTrack | null>(null);
  const handleTrack = useCallback((track: MediaStreamTrack | null) => {
    trackRef.current = track;
    focusedOnCardRef.current = false;
    setCameraTrack(track);
  }, []);
  /** Focus is held still (calibrated or set by hand): no focus hints, nothing that starts a hunt. */
  const focusLockedRef = useRef(false);
  const [focusLocked, setFocusLocked] = useState(false);
  /** The focus panel is open: watch the card but don't scan it. */
  const calibratingRef = useRef(false);
  const handleFocusLock = useCallback((locked: boolean) => {
    focusLockedRef.current = locked;
    setFocusLocked(locked);
  }, []);
  const handleFocusPanel = useCallback((open: boolean) => {
    calibratingRef.current = open;
  }, []);
  /**
   * How sharp the picture is now, for the focus meter: the card's text (the
   * same score a scan needs) when there's an outline, else the middle of the
   * picture. With `region`, that spot.
   */
  const measureFocus = useCallback((region?: Quad | null): FocusReading<Quad> | null => {
    const grab = grabRef.current;
    const video = frameSizeRef.current;
    if (!grab || !video) return null;
    const quad = region === undefined ? lastQuadRef.current : region;
    const maxSide = captureMaxSide(quad, video.width, video.height);
    const canvas = grab(maxSide);
    if (!canvas) return null;
    const frame = canvasToRgba(canvas, maxSide);
    if (quad) {
      const text = measureText(frame, scaleQuad(quad, frame.width / video.width));
      if (text !== null) return { value: text, kind: "text", region: quad };
    }
    const middle = {
      x: Math.round(frame.width * 0.3),
      y: Math.round(frame.height * 0.3),
      width: Math.round(frame.width * 0.4),
      height: Math.round(frame.height * 0.4),
    };
    const value = regionSharpness(frame, middle);
    return Number.isFinite(value) ? { value, kind: "picture", region: null } : null;
  }, []);
  const trackerRef = useRef<AutoCaptureTracker | null>(null);
  if (!trackerRef.current) {
    trackerRef.current = new AutoCaptureTracker({
      stableMs: timing.stableMs,
      missesToRearm: timing.missesToLeave,
    });
  }

  const [autoAdd, setAutoAdd] = useState(() => readToggle(AUTO_ADD_KEY, true));
  const [soundOn, setSoundOn] = useState(() => readToggle(SOUND_KEY, true));
  const signalRef = useRef<ReturnType<typeof createLockSignal> | null>(null);
  if (!signalRef.current) signalRef.current = createLockSignal();
  const [flashId, setFlashId] = useState<number | null>(null);

  const [reading, setReading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Unsure looks so far at the card in view (0 when not retrying). */
  const [attempt, setAttempt] = useState(0);
  /** The last look was too blurry to trust: refocusing and looking again. */
  const [soft, setSoft] = useState(false);
  /** Snap mode: the text sharpness of the last look, shown while it waits for a sharper one. */
  const [softScore, setSoftScore] = useState<number | null>(null);
  /** Blurry looks in a row at this card (they don't count as attempts, up to MAX_SOFT_LOOKS). */
  const softLooksRef = useRef(0);
  /** What the card looked like when it was last captured, to spot another card put down in its place. */
  const swapWatchRef = useRef(new SwapWatch());
  const [noCardLong, setNoCardLong] = useState(false);
  /** The scan on screen: a lock, or the matches of an unsure one. */
  const [view, setView] = useState<KeptScan | null>(null);
  /** The scan and card last written to the training log ("scanId:cardId"). */
  const loggedRef = useRef<string | null>(null);
  /** Recent scans' reads by scan id, for cards picked later from the snap list or the pile. */
  const forLogRef = useRef(new Map<number, ScanForLog>());
  /** Training log: when each deck run guess was logged, so fixing the guess fixes its entry too. */
  const guessLoggedAtRef = useRef(new Map<number, string>());
  const debugRef = useRef(debug);
  // Read once: a flag doesn't change while the page is open.
  const v2Ref = useRef(deckRunV2);
  debugRef.current = debug;
  /** The latest scan, for the debug panel. */
  const [lastScan, setLastScan] = useState<KeptScan | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  /** The deck run, if one is going or just finished. */
  const [run, setRun] = useState<DeckRunState | null>(null);
  const runRef = useRef<DeckRunState | null>(null);
  runRef.current = run;
  /** Said once when an unsure card goes into the check later pile. */
  const [pileNote, setPileNote] = useState<string | null>(null);

  /** Snap mode, as switched (it only runs when cards can be added, see snapMode). */
  const [snapOn, setSnapOn] = useState(() => readToggle(SNAP_KEY, false));
  const snapMode = snapOn && canAdd(scan);
  const snapModeRef = useRef(snapMode);
  /** Snap mode's queue, oldest first. The ref is what the worker reads. */
  const snapsRef = useRef<SnapItem[]>([]);
  const [snaps, setSnaps] = useState<SnapItem[]>([]);
  const dispatchSnap = useCallback((action: SnapAction) => {
    snapsRef.current = snapReducer(snapsRef.current, action);
    setSnaps(snapsRef.current);
  }, []);
  /** Counts adds made from the queue, so Undo reaches the last one. */
  const addSeqRef = useRef(0);
  /** The queue's worker is running. */
  const snapWorkingRef = useRef(false);
  /** Snapping is holding off: too many snaps still waiting to be identified. */
  const [backlog, setBacklog] = useState(false);
  const ocrOnRef = useRef(false);
  ocrOnRef.current = recognizer.state.status === "ready" && recognizer.state.ocr;

  const capturingRef = useRef(false);
  const scanIdRef = useRef(0);
  const attemptsRef = useRef(0);
  const bestRef = useRef<KeptScan | null>(null);
  /** What each look at the current card picked (its top card id), for looksAgree. */
  const looksRef = useRef<(string | null)[]>([]);
  /** Why the tracker was armed when this card's first look started. */
  const seriesReasonRef = useRef<RearmReason | "manual">("start");
  /** The last snap had no card in it: say so instead of "Got this one". */
  const emptySnapRef = useRef(false);
  /** The card that was last locked or added, while it may still be in view. */
  const currentCardRef = useRef<string | null>(null);
  const lockRef = useRef<Lock | null>(null);

  // Callbacks from the detection loop read these, so they never go stale.
  const scanRef = useRef(scan);
  const autoAddRef = useRef(autoAdd);
  const soundRef = useRef(soundOn);
  useEffect(() => {
    scanRef.current = scan;
    autoAddRef.current = autoAdd;
    soundRef.current = soundOn;
    snapModeRef.current = snapMode;
  });

  const updateLock = useCallback((next: Lock | null) => {
    lockRef.current = next;
    setLock(next);
  }, []);

  // The server has to have an image index for this model, or there's nothing
  // to match against.
  const unavailableRef = useRef(false);
  const giveUp = useCallback(
    (notice: string, reason?: string) => {
      if (unavailableRef.current) return;
      unavailableRef.current = true;
      onUnavailable(notice, reason);
    },
    [onUnavailable],
  );

  // An empty image index still scans: the card is found, squared up and read,
  // and the set and number at the bottom find the printing (see fuse.ts path b).
  const indexReady =
    status.data !== undefined && status.data.enabled && status.data.modelId === EMBED_MODEL.id;
  const textOnly = indexReady && status.data.indexed === 0;
  // Read in the scan callbacks: with nothing indexed, the recognizer skips
  // embeddings that could only come back empty (see orientation.ts).
  const imageIndexRef = useRef(true);
  imageIndexRef.current = !textOnly;

  // Why a scan didn't land, to the server logs (see missReport.ts).
  const { mutate: sendMiss } = api.scan.reportMiss.useMutation();
  const reportMiss = useCallback(
    (input: Omit<MissInput, "textOnly">) => {
      sendMiss(
        { summary: missSummary({ ...input, textOnly: !imageIndexRef.current }), device: navigator.userAgent },
        { onError: () => undefined },
      );
    },
    [sendMiss],
  );

  useEffect(() => {
    if (status.isError) {
      giveUp("Couldn't reach the card scanner, so this reads card names instead.", status.error?.message);
    } else if (status.data && !indexReady) {
      giveUp("The card scanner isn't set up yet, so this reads card names instead.");
    }
  }, [status.isError, status.error, status.data, indexReady, giveUp]);

  // Load the models only once we know there's something to match against.
  useEffect(() => {
    if (indexReady) void load();
  }, [indexReady, load]);

  useEffect(() => {
    if (loadState.status === "failed") {
      giveUp("The card scanner didn't load on this device, so this reads card names instead.", loadState.error);
    }
  }, [loadState, giveUp]);

  const modelsReady = loadState.status === "ready";

  const handleFrameSource = useCallback((grab: FrameGrabber | null) => {
    grabRef.current = grab;
    setHasFrames(grab !== null);
  }, []);

  const handleReady = useCallback((size: { width: number; height: number }) => {
    frameSizeRef.current = size;
    setFrameSize(size);
  }, []);

  // The flash shows for flashMs after each lock.
  useEffect(() => {
    if (flashId === null) return;
    const id = setTimeout(() => setFlashId(null), timing.flashMs);
    return () => clearTimeout(id);
  }, [flashId, timing.flashMs]);

  /** Sure about it (or, in a deck run, a good guess): lock on, signal, and add it if allowed. */
  const lockOnto = useCallback(
    (
      kept: KeptScan,
      candidate: RecognitionCandidate,
      reason: RearmReason | "manual",
      guess: { tier: GuessTier; options: MatchOption[] } | null = null,
    ) => {
      const option = toOption(candidate);
      // The same card nudged in place (the outline jumped but never left):
      // nothing new to add or announce.
      if (reason === "swap" && currentCardRef.current === option.id) return;

      const current = scanRef.current;
      const autoAdded = (autoAddRef.current || runRef.current?.phase === "running") && canAdd(current);
      currentCardRef.current = option.id;
      updateLock({ scanId: kept.id, option, autoAdded, undone: false, ...(guess ? { guess: guess.tier } : {}) });
      setView(kept);
      setSelectedCardId(option.id);
      setListOpen(!autoAdded);
      setNotice(null);
      setPileNote(null);
      setFlashId(kept.id);
      signalRef.current?.play({ sound: soundRef.current });
      current.clearAdded();
      if (autoAdded) {
        void (guess ? current.add(option, { guess }) : current.add(option));
        // Training log (debug only, this device only): what each candidate
        // scored, and that the scanner's pick was kept.
        if (debugRef.current) {
          loggedRef.current = `${kept.id}:${option.id}`;
          const at = logScan({
            how: "auto",
            chosen: option.id,
            confident: !guess,
            ...scanForLog(kept, encodeSymbol),
          });
          if (guess && at) guessLoggedAtRef.current.set(kept.id, at);
        }
      }
    },
    [updateLock],
  );

  /** Not sure (or no card in this burst): look again, or show what it found. */
  const notSure = useCallback(
    (kept: KeptScan, mode: "auto" | "manual") => {
      // A new card's first look starts a new list of what each look picked.
      if (attemptsRef.current === 0) looksRef.current = [];
      looksRef.current.push(kept.result?.candidates[0]?.card.id ?? null);
      attemptsRef.current += 1;
      bestRef.current = bestOf(bestRef.current, kept);
      if (mode === "auto" && attemptsRef.current < MAX_SCAN_ATTEMPTS) {
        setAttempt(attemptsRef.current);
        trackerRef.current?.arm("retry");
        return;
      }

      const shown = bestRef.current;
      reportMiss({
        outcome: shown.found && (shown.result?.candidates.length ?? 0) > 0 ? "unsure" : "missed",
        mode,
        attempts: attemptsRef.current,
        foundCard: shown.found,
        timings: shown.timings,
        ocr: shown.ocr,
        result: shown.result,
      });
      attemptsRef.current = 0;
      bestRef.current = null;
      setAttempt(0);
      if (!shown.found) {
        setNotice(mode === "manual" ? NO_CARD_NOTICE : NO_LOOK_NOTICE);
        return;
      }
      updateLock(null);
      currentCardRef.current = null;
      setNotice(null);
      // In a deck run the best look gets one more, looser judging (see
      // runVerdict): a good guess goes in, marked as a guess; anything else
      // goes in the pile, and the run goes on. With review on, plain
      // scanning with auto add guesses too (marked in the review list), and
      // anything else shows the matches as usual.
      const candidates = shown.result?.candidates ?? [];
      const inRun = runRef.current?.phase === "running";
      const reviewGuess = scanRef.current.review && autoAddRef.current;
      if (v2Ref.current && (inRun || reviewGuess) && candidates.length > 0) {
        const ocrName = shown.ocr?.name ?? null;
        const verdict = runVerdict(shown.result, { looksAgree: mode === "auto" && looksAgree(looksRef.current) });
        // Blurry text is never trusted, as a guess either.
        const blurry = shown.textSharpness !== null && shown.textSharpness < knobs.TEXT_SHARPNESS_MIN;
        if ((verdict.kind === "guess" || verdict.kind === "sure") && !blurry && canAdd(scanRef.current)) {
          const option = toOption(verdict.pick);
          // The same card nudged in place: already in, nothing new.
          if (seriesReasonRef.current === "swap" && currentCardRef.current === option.id) return;
          const tier: GuessTier = verdict.kind === "guess" ? verdict.tier : "guess";
          const options = candidates.filter((other) => other.card.id !== option.id).map(toOption);
          const guess = { id: shown.id, ocrName, option, options, tier };
          lockOnto(shown, verdict.pick, seriesReasonRef.current, { tier, options });
          if (inRun) setRun((current) => (current ? { ...current, guesses: [...current.guesses, guess] } : current));
          const label = tier === "prettySure" ? "Pretty sure" : "Best guess";
          setPileNote(
            scanRef.current.review
              ? `${label}: ${option.name}. Check it in the review list.`
              : `${label}: ${option.name}. Fix it in the run panel if it's wrong.`,
          );
          return;
        }
      }
      if (inRun && candidates.length > 0) {
        const ocrName = shown.ocr?.name ?? null;
        const noIdea = v2Ref.current && runVerdict(shown.result).kind === "noIdea";
        const item = { id: shown.id, ocrName, options: candidates.map(toOption), ...(noIdea ? { noIdea } : {}) };
        setRun((current) => (current ? { ...current, checkLater: [...current.checkLater, item] } : current));
        setView(null);
        setListOpen(false);
        setSelectedCardId(null);
        setPileNote(
          noIdea
            ? "No idea on that one, so it's in check later. Next card."
            : `Not sure about ${ocrName ?? "that one"}, so it's in check later. Next card.`,
        );
        scanRef.current.clearAdded();
        return;
      }
      setView(shown);
      setListOpen(true);
      setSelectedCardId(shown.result?.candidates[0]?.card.id ?? null);
      scanRef.current.clearAdded();
    },
    [updateLock, lockOnto, reportMiss],
  );

  /** Point the lens at the card again (not when focus is held: it's calibrated for this spot). */
  const refocusOnCard = useCallback(async (quad: Quad | null) => {
    const track = trackRef.current;
    const video = frameSizeRef.current;
    if (track && quad && video && !focusLockedRef.current) {
      const cx = quad.reduce((sum, p) => sum + p.x, 0) / quad.length / video.width;
      const cy = quad.reduce((sum, p) => sum + p.y, 0) / quad.length / video.height;
      await refocus(track, cx, cy);
    }
  }, []);

  /**
   * Snap mode: work out one snapped card. A sure one is added, an unsure one
   * offers its best guesses (and goes in a deck run's pile), and one with no
   * card found is marked missed. Its frames are let go either way.
   */
  const identifySnap = useCallback(
    async (item: SnapItem) => {
      const frames = item.frames ?? [];
      let outcome: RecognitionOutcome | null = null;
      let failure: string | null = null;
      for (let tries = 0; tries < SNAP_TRIES; tries++) {
        dispatchSnap({ type: "start", id: item.id, ...(tries === 0 ? { at: Date.now() } : {}) });
        try {
          const next = await recognize(frames, { allowGuideFallback: true, imageIndex: imageIndexRef.current });
          outcome = outcome ? bestOf(outcome, next) : next;
          // The same frames give the same answer, unless the text reader
          // hiccuped on a card it found: only then is a second go worth it.
          const ocrHiccup = next.capture !== null && next.ocr === null && ocrOnRef.current;
          if (!ocrHiccup || sureMatch(next.result) !== null) break;
        } catch (error) {
          console.error(error);
          failure = error instanceof Error ? error.message : "Something went wrong.";
        }
      }
      if (!outcome) {
        dispatchSnap({ type: "missed", id: item.id, note: `Something went wrong: ${failure ?? "no answer"}` });
        return;
      }
      const kept = keepScan(outcome, item.id, debugRef.current, null);
      setLastScan(kept);
      rememberForLog(forLogRef.current, kept, debugRef.current);
      const ocrName = outcome.ocr?.name ?? null;
      const candidates = (outcome.result?.candidates ?? []).map(toOption);
      const found = outcome;
      /** Before the item's last word: what it did, step by step, and the card right side up. */
      const inspected = (result: "added" | "unsure" | "missed") => {
        const capture = found.capture;
        if (result !== "added") {
          reportMiss({
            outcome: result,
            mode: "snap",
            foundCard: capture !== null,
            timings: found.timings,
            ocr: found.ocr,
            result: found.result,
          });
        }
        // The card as it was read, turned the way it reads, unless that's
        // sideways (a split card or a battle read as landscape keeps the
        // portrait picture).
        const picture =
          capture && candidates.length > 0 && (found.orientation === 0 || found.orientation === 180)
            ? (found.orientedCard ?? capture.best)
            : (capture?.best ?? null);
        dispatchSnap({
          type: "inspected",
          id: item.id,
          trace: buildSnapTrace({
            detection: capture?.detection ?? null,
            frames: capture?.cards.length ?? 0,
            textSharpness: null,
            upright: found.upright,
            orientation: found.orientation,
            orientationsTried: found.orientationsTried,
            ocr: found.ocr,
            server: found.server,
            result: found.result,
            setSymbol: found.setSymbol,
            timings: found.timings,
            outcome: result,
            sureAt: AUTO_ADD_MIN_SCORE,
            soft: item.soft,
          }),
          timings: found.timings,
          thumb: picture ? snapThumb(picture, null) : null,
          turned: found.upright?.turn === 180,
          retryFrame: result === "added" ? null : (capture?.frame ?? null),
        });
      };
      if (!outcome.capture || candidates.length === 0) {
        inspected("missed");
        dispatchSnap({ type: "missed", id: item.id, ocrName });
        return;
      }
      const sure = sureMatch(outcome.result);
      if (sure && item.soft) {
        // Sure, but from a soft picture: never added without a look.
        const option = toOption(sure);
        const others = candidates.filter((candidate) => candidate.id !== option.id);
        inspected("unsure");
        dispatchSnap({
          type: "unsure",
          id: item.id,
          candidates: [option, ...others],
          ocrName,
          note: "The picture was a bit soft, so tap it to add.",
        });
        if (runRef.current?.phase === "running") {
          const pileItem = { id: item.id, ocrName, options: [option, ...others] };
          setRun((run) => (run ? { ...run, checkLater: [...run.checkLater, pileItem] } : run));
        }
        return;
      }
      if (sure) {
        const option = toOption(sure);
        // Like lockOnto: the outline jumped but it's the card snapped just
        // before, nudged. Nothing new.
        if (item.reason === "swap" && previousCardId(snapsRef.current, item.id) === option.id) {
          dispatchSnap({ type: "drop", id: item.id });
          return;
        }
        const current = scanRef.current;
        const others = candidates.filter((candidate) => candidate.id !== option.id);
        if (canAdd(current)) {
          // Wait for it, so the next add starts after this one is in.
          const ok = await current.add(option);
          inspected(ok !== false ? "added" : "unsure");
          if (ok !== false) {
            dispatchSnap({ type: "added", id: item.id, option, seq: ++addSeqRef.current, candidates });
            if (debugRef.current) {
              loggedRef.current = `${kept.id}:${option.id}`;
              logScan({
                how: "auto",
                chosen: option.id,
                confident: true,
                ...scanForLog(kept, encodeSymbol),
              });
            }
            return;
          }
          dispatchSnap({
            type: "unsure",
            id: item.id,
            candidates: [option, ...others],
            ocrName,
            note: "Couldn't add it. Tap it to try again.",
          });
          return;
        }
        inspected("unsure");
        dispatchSnap({ type: "unsure", id: item.id, candidates: [option, ...others], ocrName, note: "Sign in to add it." });
        return;
      }
      inspected("unsure");
      const knownCard = outcome.result?.cardSure?.name;
      dispatchSnap({
        type: "unsure",
        id: item.id,
        candidates,
        ocrName,
        ...(knownCard ? { note: `It's ${knownCard}. Tap the right printing.` } : {}),
      });
      // In a deck run it goes in the check later pile too, like notSure.
      if (runRef.current?.phase === "running") {
        const pileItem = { id: item.id, ocrName, options: candidates };
        setRun((run) => (run ? { ...run, checkLater: [...run.checkLater, pileItem] } : run));
      }
    },
    [recognize, dispatchSnap, reportMiss],
  );

  /** Work through the queue, one snap at a time. Safe to call any time: only one runs. */
  const pumpSnaps = useCallback(async () => {
    if (snapWorkingRef.current) return;
    snapWorkingRef.current = true;
    try {
      for (let item = nextQueued(snapsRef.current); item; item = nextQueued(snapsRef.current)) {
        const started = performance.now();
        try {
          await identifySnap(item);
        } catch (error) {
          console.error(error);
          dispatchSnap({ type: "missed", id: item.id, note: "Something went wrong." });
        }
        const ms = Math.round(performance.now() - started);
        dispatchSnap({ type: "timed", id: item.id, ms });
        console.info(`Snap ${item.id} worked out in ${ms} ms`);
        setBacklog(false);
        // A breather before the next one, so the page and the camera keep up.
        if (nextQueued(snapsRef.current)) await sleep(timing.snapRestMs);
      }
    } finally {
      snapWorkingRef.current = false;
    }
  }, [identifySnap, dispatchSnap, timing.snapRestMs]);

  /** Snap mode: the picture is good. Say so, queue it, and start working on it. */
  const snap = useCallback(
    (frames: RgbaImage[], thumb: string | null, reason: RearmReason | "manual", soft = false) => {
      const id = ++scanIdRef.current;
      dispatchSnap({
        type: "snap",
        item: { id, at: Date.now(), frames, thumb, status: "queued", attempts: 0, reason, ...(soft ? { soft } : {}) },
      });
      setFlashId(id);
      signalRef.current?.play({ sound: soundRef.current });
      setNotice(null);
      setPileNote(null);
      setBacklog(false);
      void pumpSnaps();
    },
    [dispatchSnap, pumpSnaps],
  );

  const startCapture = useCallback(
    async (mode: "auto" | "manual") => {
      if (capturingRef.current || !modelsReady) return;
      const grab = grabRef.current;
      if (!grab) return;
      const tracker = trackerRef.current!;
      const reason = mode === "manual" ? "manual" : tracker.rearmedBy;
      const snapping = mode === "auto" && snapModeRef.current;
      if (snapping && waitingCount(snapsRef.current) >= MAX_WAITING_SNAPS) {
        // Too many snaps still waiting: hold off (their frames add up) and
        // try again on a later tick, as if it hadn't fired.
        setBacklog(true);
        tracker.arm(reason);
        return;
      }
      if (reason !== "retry") {
        // A new card (or a fresh start): forget the looks at the last one.
        attemptsRef.current = 0;
        bestRef.current = null;
        seriesReasonRef.current = reason;
        softLooksRef.current = 0;
        setAttempt(0);
        setSoft(false);
      }
      capturingRef.current = true;
      tracker.disarm();
      setReading(true);
      setErrorMessage(null);

      try {
        const video = frameSizeRef.current;
        const maxSide = video
          ? captureMaxSide(lastQuadRef.current, video.width, video.height)
          : captureMaxSide(null, 0, 0);
        // Holding still is when phones refocus, so wait for the card's part
        // of the picture to stop getting sharper, and read the sharpest frames.
        const sampler = new FocusSampler<RgbaImage>({
          keep: timing.burstSize,
          maxSamples: Math.max(timing.burstSize, timing.focusMaxSamples),
        });
        const quad = lastQuadRef.current;
        let measuredText = true;
        /** Snap mode's thumbnail comes from the sharpest frame. */
        let sharpest: { frame: RgbaImage; quad: Quad | null; score: number } | null = null;
        while (!sampler.done()) {
          if (sampler.count > 0) await sleep(timing.burstGapMs);
          const canvas = grab(maxSide);
          if (!canvas) break;
          const frame = canvasToRgba(canvas, maxSide);
          const toFrame = video ? frame.width / video.width : 1;
          // With an outline, score how sharp the card's text is (the art
          // looks sharp long before the letters do). Without, the whole picture.
          const inFrame = quad ? scaleQuad(quad, toFrame) : null;
          const region = inFrame ? quadBounds(inFrame, frame.width, frame.height) : undefined;
          const text = inFrame && region && region.width > 2 && region.height > 2 ? measureText(frame, inFrame) : null;
          if (text === null) measuredText = false;
          const score = text ?? regionSharpness(frame);
          sampler.add(frame, score);
          if (snapping && (!sharpest || score > sharpest.score)) sharpest = { frame, quad: inFrame, score };
        }
        const frames = sampler.frames();
        const sharpness = quad && measuredText && Number.isFinite(sampler.bestScore) ? sampler.bestScore : null;
        if (snapping) {
          // Snap mode only checks the picture here; the card is worked out
          // in the background (identifySnap).
          const blurry = sharpness !== null && sharpness < knobs.TEXT_SHARPNESS_MIN;
          setSoftScore(sharpness);
          if ((!quad || blurry) && softLooksRef.current < SNAP_SOFT_LOOKS) {
            softLooksRef.current += 1;
            setSoft(true);
            await refocusOnCard(quad);
            await sleep(timing.burstGapMs * 3);
            trackerRef.current?.arm("retry");
            return;
          }
          // Sharp, or as sharp as it's going to get: snap it and move on.
          // A soft one is still worked out, but waits for a tap to add.
          softLooksRef.current = 0;
          setSoft(false);
          const best = sharpest as { frame: RgbaImage; quad: Quad | null } | null;
          const picture = best ? snapPicture(best.frame, best.quad) : { thumb: null, empty: false };
          // Nothing there after all (the card was lifted as it snapped, or
          // it's paper): don't queue it. The tracker waits for a new card.
          if (picture.empty) {
            emptySnapRef.current = true;
            setWaitReason("empty");
            return;
          }
          snap(frames, picture.thumb, seriesReasonRef.current, !quad || blurry);
          return;
        }
        const outcome = await recognize(frames, { allowGuideFallback: mode === "manual", imageIndex: imageIndexRef.current });
        const kept = keepScan(outcome, ++scanIdRef.current, debug, sharpness);
        setLastScan(kept);
        rememberForLog(forLogRef.current, kept, debug);
        // Blurry text is never trusted, however sure the reads look: refocus
        // and look again (a few times, then fall through to the pick list).
        const blurry = sharpness !== null && sharpness < knobs.TEXT_SHARPNESS_MIN && outcome.capture !== null;
        if (blurry && softLooksRef.current < MAX_SOFT_LOOKS) {
          softLooksRef.current += 1;
          setSoft(true);
          await refocusOnCard(quad);
          // Give the lens a moment before the next look starts sampling.
          await sleep(timing.burstGapMs * 3);
          if (mode === "auto") trackerRef.current?.arm("retry");
          else notSure(kept, mode);
          return;
        }
        setSoft(false);
        const sure = blurry ? null : sureMatch(outcome.result);
        if (sure) {
          attemptsRef.current = 0;
          bestRef.current = null;
          softLooksRef.current = 0;
          setAttempt(0);
          lockOnto(kept, sure, seriesReasonRef.current);
        } else {
          notSure(kept, mode);
        }
      } catch (error) {
        console.error(error);
        setErrorMessage(error instanceof Error ? error.message : "Something went wrong.");
      } finally {
        capturingRef.current = false;
        setReading(false);
      }
    },
    [
      modelsReady,
      recognize,
      timing.burstGapMs,
      timing.burstSize,
      timing.focusMaxSamples,
      debug,
      lockOnto,
      notSure,
      refocusOnCard,
      snap,
    ],
  );

  // The loop below runs on an interval; read the latest callback through a
  // ref so it doesn't restart on every render.
  const startCaptureRef = useRef(startCapture);
  useEffect(() => {
    startCaptureRef.current = startCapture;
  }, [startCapture]);

  // Live detection: about 4 times a second, skipping a tick if the last one
  // (or a capture) is still running. A still outline starts a scan.
  useEffect(() => {
    if (!modelsReady || !hasFrames) return;
    let busy = false;
    let stopped = false;
    let lastSeen = Date.now();
    let longGone = false;

    let lastTick = 0;
    const tick = async () => {
      if (busy || capturingRef.current) return;
      // While a snap is being worked out, look much less often: identifying
      // is the heavy part, and the next card can wait a moment.
      if (snapWorkingRef.current && Date.now() - lastTick < timing.snapLiveGapMs) return;
      lastTick = Date.now();
      const grab = grabRef.current;
      if (!grab) return;
      busy = true;
      try {
        const canvas = grab(LIVE_MAX_SIDE);
        if (!canvas) return;
        // The grab canvas is reused, so take its size before awaiting.
        const grabbed = { width: canvas.width, height: canvas.height };
        const frame = canvasToRgba(canvas, LIVE_MAX_SIDE);
        const detection = await detect(frame);
        if (stopped) return;
        const video = frameSizeRef.current ?? grabbed;
        const toVideo = video.width / frame.width;
        // Only an outline it's sure of counts as a card (the lock bar).
        const sure = detection && detection.source !== "guide" && detection.score >= knobs.DETECT_MIN_SCORE;
        const quad = sure ? scaleQuad(detection.quad, toVideo) : null;
        const now = Date.now();
        lastQuadRef.current = quad;
        if (calibratingRef.current) {
          // Calibrating: show the outline (the meter reads the card's text)
          // but don't scan the target, and leave the tracker as it was.
          setLiveQuad(quad);
          setLiveRaw(null);
          setOutlineStill(false);
          setWaitReason(null);
          return;
        }
        const update = trackerRef.current!.update(quad, video.width, video.height, now);
        // Point the lens at a card once when it arrives, not again while it's
        // held: a new focus point is itself a refocus.
        const track = trackRef.current;
        if (quad && track && !focusedOnCardRef.current && !focusLockedRef.current) {
          focusedOnCardRef.current = true;
          const cx = quad.reduce((sum, p) => sum + p.x, 0) / quad.length / video.width;
          const cy = quad.reduce((sum, p) => sum + p.y, 0) / quad.length / video.height;
          void focusAt(track, cx, cy);
        }
        setLiveQuad(quad);
        setLiveRaw(
          detection && {
            quad: scaleQuad(detection.quad, toVideo),
            source: detection.source,
            score: detection.score,
            fit: detection.fit,
            sleeve: detection.sleeve,
          },
        );
        setOutlineStill(update.locked);

        if (quad) lastSeen = now;
        const gone = !quad && now - lastSeen >= timing.noCardMs;
        if (gone) focusedOnCardRef.current = false;
        if (gone !== longGone) {
          longGone = gone;
          setNoCardLong(gone);
        }
        // A different card put down in the same spot never leaves the frame
        // or jumps, so the tracker wouldn't re-arm: compare how it looks.
        const tracker = trackerRef.current!;
        const liveQuad = sure ? detection.quad : null;
        if (update.fire) {
          swapWatchRef.current.reset(liveQuad ? signatureOf(frame, liveQuad) : null);
          void startCaptureRef.current("auto");
        } else if (!tracker.isArmed) {
          // Gone from view or moving since the capture: a hand may be
          // swapping it, so a smaller change in look counts as a new card.
          if (!liveQuad || !update.locked) swapWatchRef.current.disturb();
          else if (swapWatchRef.current.check(signatureOf(frame, liveQuad))) tracker.arm("swap");
        }
        if (update.fire) emptySnapRef.current = false;
    setWaitReason(
      !quad || update.fire
        ? null
        : !update.locked
          ? "steady"
          : tracker.isArmed
            ? null
            : emptySnapRef.current
              ? "empty"
              : "done",
    );
      } catch (error) {
        console.error("Live card detection failed", error);
      } finally {
        busy = false;
      }
    };

    const id = setInterval(() => void tick(), timing.tickMs);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [modelsReady, hasFrames, detect, timing.tickMs, timing.noCardMs, timing.snapLiveGapMs]);

  const handleCameraError = useCallback((error: unknown) => {
    console.error(error);
    setCameraError(classifyCameraError(error));
  }, []);

  const retryCamera = () => {
    setCameraError(null);
    setFrameSize(null);
    frameSizeRef.current = null;
    setCameraKey((key) => key + 1);
  };

  /** The last copy added is this lock's own, so Undo takes back the right one. */
  const lockOwnsLastAdd = (current: Lock) => {
    const last = scan.added[scan.added.length - 1];
    return current.autoAdded && !current.undone && last?.cardId === current.option.id;
  };

  const undo = () => {
    const current = lockRef.current;
    // A deck run's guess comes out the guess's way: into the pile.
    if (current?.guess && !current.undone && runRef.current?.guesses.some((guess) => guess.id === current.scanId)) {
      void fixGuess(current.scanId, null);
      return;
    }
    if (!current || !lockOwnsLastAdd(current)) return;
    scan.undo();
    if (debug && loggedRef.current?.startsWith(`${current.scanId}:`)) {
      markLastUndone();
      loggedRef.current = null;
    }
    currentCardRef.current = null;
    updateLock({ ...current, undone: true });
    setListOpen(true);
  };

  /** Clear the lock (taking its copy back out) and look at the card in view again. */
  const rescan = () => {
    const current = lockRef.current;
    if (current && lockOwnsLastAdd(current)) {
      scan.undo();
      // A guess being looked at again isn't a guess any more.
      if (current.guess) {
        setRun((run) => (run ? { ...run, guesses: run.guesses.filter((guess) => guess.id !== current.scanId) } : run));
      }
    }
    updateLock(null);
    currentCardRef.current = null;
    attemptsRef.current = 0;
    bestRef.current = null;
    setAttempt(0);
    setView(null);
    setListOpen(false);
    setSelectedCardId(null);
    setNotice(null);
    setErrorMessage(null);
    scan.clearAdded();
    softLooksRef.current = 0;
    setSoft(false);
    trackerRef.current?.arm();
    // No outline to wait for: scan what's in front of the camera now. Snap
    // mode needs an outline, so it waits for one.
    if (!lastQuadRef.current && !snapModeRef.current) void startCapture("manual");
  };

  /** After a manual add, "Scan next card": clear the result and wait for the next card. */
  const scanNext = () => {
    updateLock(null);
    setView(null);
    setListOpen(false);
    setSelectedCardId(null);
    scan.clearAdded();
  };

  // A deck run counts each copy added while it's open, with the time. A
  // copy taken back out (Undo, a fixed guess) comes off again.
  const addedListRef = useRef(scan.added);
  useEffect(() => {
    const previousList = addedListRef.current;
    addedListRef.current = scan.added;
    const { added, removed } = diffCards(previousList, scan.added);
    if (added.length === 0 && removed.length === 0) return;
    // A snap's copy taken back out (its Undo, or the session list's): that
    // snap goes back to picking.
    for (const cardId of removed) {
      const snapped = lastAdded(snapsRef.current);
      if (snapped?.option?.id === cardId) dispatchSnap({ type: "undone", id: snapped.id });
    }
    const at = Date.now();
    setRun((current) => (current ? { ...current, adds: applyRunChanges(current.adds, added, removed, at) } : current));
  }, [scan.added, dispatchSnap]);

  const startRun = (deck: RunDeck) => {
    setRun({ phase: "running", startedAt: Date.now(), endedAt: null, adds: [], checkLater: [], guesses: [], deck });
    // With review on, what's scanned now is for this deck (v2 only: v1 builds no deck).
    if (scan.review && deckRunV2) scan.setRunDeck(deck);
    setPileNote(null);
    if (soundOn) signalRef.current?.unlock();
  };
  const finishRun = () => {
    setRun((current) => (current ? { ...current, phase: "done", endedAt: Date.now() } : current));
    if (scan.review && deckRunV2) scan.setRunDeck(null);
    setPileNote(null);
  };
  const dropFromPile = (itemId: number) =>
    setRun((current) =>
      current ? { ...current, checkLater: current.checkLater.filter((item) => item.id !== itemId) } : current,
    );
  /**
   * A deck run's guess was wrong: take its copy out and add the right one, or
   * (no option) put it in the check later pile instead.
   */
  const fixGuess = async (itemId: number, option: MatchOption | null) => {
    const guess = runRef.current?.guesses.find((entry) => entry.id === itemId);
    if (!guess || (guess.fixed ?? false) || (guess.busy ?? false)) return;
    const patch = (change: Partial<typeof guess>) =>
      setRun((current) =>
        current
          ? { ...current, guesses: current.guesses.map((entry) => (entry.id === itemId ? { ...entry, ...change } : entry)) }
          : current,
      );
    patch({ busy: true });
    if (!(await scan.remove(guess.option.id))) {
      patch({ busy: false });
      return;
    }
    // Its lock is out of date now.
    if (lockRef.current?.scanId === itemId) {
      updateLock(null);
      currentCardRef.current = null;
      setView(null);
      setListOpen(false);
      setSelectedCardId(null);
    }
    setPileNote(null);
    // Training log: the guess's entry now says the right card, or (sent to
    // the pile) stops counting; a pick from the pile is logged on its own.
    const loggedAt = guessLoggedAtRef.current.get(itemId);
    if (debug && loggedAt) {
      guessLoggedAtRef.current.delete(itemId);
      if (option) relabelScan(loggedAt, option.id);
      else markUndone(loggedAt);
    }
    if (option && (await scan.add(option))) {
      const others = [guess.option, ...guess.options.filter((other) => other.id !== option.id)];
      patch({ option, options: others, fixed: true, busy: false });
      return;
    }
    const item = { id: itemId, ocrName: guess.ocrName, options: [guess.option, ...guess.options] };
    setRun((current) =>
      current
        ? {
            ...current,
            guesses: current.guesses.filter((entry) => entry.id !== itemId),
            checkLater: [...current.checkLater, item],
          }
        : current,
    );
  };
  /** Training log (debug only): a card picked later, from the snap list or the check later pile. */
  const logPicked = (itemId: number, option: MatchOption) => {
    const forLog = forLogRef.current.get(itemId);
    if (!debug || !forLog) return;
    forLogRef.current.delete(itemId);
    loggedRef.current = `${itemId}:${option.id}`;
    logScan({ how: "picked", chosen: option.id, confident: false, ...forLog });
  };
  /** Snap mode: the right card picked for a snap it wasn't sure about. */
  const pickSnap = async (itemId: number, option: MatchOption) => {
    const item = snapsRef.current.find((entry) => entry.id === itemId);
    if (!item || item.status !== "unsure") return;
    const ok = await scan.add(option);
    if (ok === false) return;
    dispatchSnap({ type: "added", id: itemId, option, seq: ++addSeqRef.current });
    dropFromPile(itemId);
    logPicked(itemId, option);
  };
  /** Snap mode: take the last snap's copy back out (only the last add can be undone). */
  const undoSnap = (itemId: number) => {
    const item = lastAdded(snapsRef.current);
    const last = scan.added[scan.added.length - 1];
    if (!item || item.id !== itemId || last?.cardId !== item.option?.id) return;
    scan.undo();
    if (debug && loggedRef.current?.startsWith(`${itemId}:`)) {
      markLastUndone();
      loggedRef.current = null;
    }
  };
  const pickFromPile = (itemId: number, option: MatchOption) => {
    // A snap in the pile is picked the snap's way, so its row says so too.
    if (snapsRef.current.some((entry) => entry.id === itemId && entry.status === "unsure")) {
      void pickSnap(itemId, option);
      return;
    }
    void scan.add(option).then((ok) => ok !== false && logPicked(itemId, option));
    dropFromPile(itemId);
  };

  const toggleAutoAdd = (on: boolean) => {
    setAutoAdd(on);
    saveToggle(AUTO_ADD_KEY, on);
  };

  const toggleSnap = (on: boolean) => {
    setSnapOn(on);
    saveToggle(SNAP_KEY, on);
    // Whatever the other way was showing doesn't carry over.
    updateLock(null);
    currentCardRef.current = null;
    attemptsRef.current = 0;
    bestRef.current = null;
    softLooksRef.current = 0;
    setAttempt(0);
    setSoft(false);
    setView(null);
    setListOpen(false);
    setSelectedCardId(null);
    setNotice(null);
    if (soundOn) signalRef.current?.unlock();
  };

  const toggleSound = (on: boolean) => {
    setSoundOn(on);
    saveToggle(SOUND_KEY, on);
    if (on) signalRef.current?.unlock();
  };

  const result = view?.result ?? null;
  const ocrName = view?.ocr?.name ?? null;
  const matchOptions: MatchOption[] = (result?.candidates ?? []).map(toOption);

  const loadingProgress = loadState.status === "loading" ? loadState.progress : null;

  const lastSnapAdded = lastAdded(snaps);
  const snapUndoId =
    lastSnapAdded && scan.added[scan.added.length - 1]?.cardId === lastSnapAdded.option?.id ? lastSnapAdded.id : null;

  if (!indexReady) {
    return status.isLoading ? <p className="text-sm text-gray-400">Checking the card scanner...</p> : null;
  }

  return (
    // Browsers only allow sound after a tap, so any tap here unlocks the chime.
    <div className="flex flex-col gap-4" onPointerDown={() => soundOn && signalRef.current?.unlock()}>
      {debug && textOnly && (
        <p className="text-sm text-gray-400">
          No card pictures are indexed yet, so this reads the name, the set and number at the bottom (on
          older cards the number and copyright year) and the type line, then compares the card&apos;s art with each
          likely printing&apos;s picture. When more than one printing fits, it asks you which.
        </p>
      )}
      {deckRunV2 ? (
        <DeckRun
          run={run}
          canAdd={canAdd(scan)}
          collectionName={scan.collectionName}
          onStart={startRun}
          onFinish={finishRun}
          onClose={() => setRun(null)}
          review={scan.review}
          onPick={pickFromPile}
          onSkip={dropFromPile}
          onFixGuess={(itemId, option) => void fixGuess(itemId, option)}
          onDeckRenamed={(name) => {
            const deck = run ? { ...run.deck, name } : null;
            setRun((current) => (current ? { ...current, deck: { ...current.deck, name } } : current));
            // Keeps the review list's name for the deck Add all makes, without
            // pointing new scans at it again.
            if (scan.review && deck) scan.renameRunDeck(deck);
          }}
          onDeckCreated={(id) =>
            setRun((current) => (current ? { ...current, deck: { ...current.deck, id } } : current))
          }
        />
      ) : (
        <DeckRunV1
          run={run}
          canAdd={canAdd(scan)}
          collectionName={scan.collectionName}
          onStart={() => startRun(NO_RUN_DECK)}
          onFinish={finishRun}
          onClose={() => setRun(null)}
          onPick={pickFromPile}
          onSkip={dropFromPile}
        />
      )}
      {(loadState.status === "idle" || loadingProgress !== null) && (
        <div role="status" className="flex flex-col gap-1 text-sm">
          <span>
            Loading the card scanner (about 12 MB, once)... {Math.round((loadingProgress ?? 0) * 100)}%
          </span>
          {loadState.status === "loading" && loadState.waitingOn.length > 0 && (
            <span className="text-xs text-gray-400">Still loading: {loadState.waitingOn.join(", ")}</span>
          )}
          <progress className="w-full max-w-xl" max={1} value={loadingProgress ?? 0} />
        </div>
      )}

      {cameraError ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-red-500 p-4">
          <p className="text-red-400">{cameraError.message}</p>
          <Button type="button" onClick={retryCamera}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <CameraFeed
            key={cameraKey}
            showCaptureButton={false}
            onError={handleCameraError}
            onReady={handleReady}
            onFrameSource={handleFrameSource}
            onTrack={handleTrack}
            detailed
            overlay={
              frameSize && (
                <>
                  <QuadOverlay
                    frame={frameSize}
                    quad={liveQuad}
                    locked={outlineStill}
                    raw={debug ? liveRaw : undefined}
                    wait={reading ? null : waitReason}
                    orientation={outlineStill ? view?.orientation : null}
                  />
                  {flashId !== null && (
                    <div
                      key={flashId}
                      data-testid="lock-flash"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-lg border-8 border-green-500 bg-green-500/20 motion-safe:animate-scan-lock"
                    />
                  )}
                  {lock && <LockBanner lock={lock} scan={scan} onUndo={undo} onRescan={rescan} />}
                </>
              )
            }
          />
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={autoAdd}
                onChange={(event) => toggleAutoAdd(event.target.checked)}
              />
              Auto add when sure
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={soundOn}
                onChange={(event) => toggleSound(event.target.checked)}
              />
              Sound
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                data-testid="snap-mode-toggle"
                checked={snapOn}
                disabled={!canAdd(scan)}
                onChange={(event) => toggleSnap(event.target.checked)}
              />
              Snap mode
            </label>
          </div>
          {snapOn && !canAdd(scan) && (
            <p className="text-sm text-gray-400">Snap mode adds as it goes, so it needs you signed in with a collection.</p>
          )}
          <FocusCalibration
            track={cameraTrack}
            measure={measureFocus}
            textMin={knobs.TEXT_SHARPNESS_MIN}
            onLockChange={handleFocusLock}
            onOpenChange={handleFocusPanel}
          />
        </div>
      )}

      {reading && <p>{snapMode ? "Taking the picture..." : "Reading the card..."}</p>}
      {snapMode && backlog && (
        <p className="text-sm text-gray-400" data-testid="snap-backlog">
          Holding off: {waitingCount(snaps)} cards still being worked out. It snaps the next one when one of them is
          done.
        </p>
      )}
      {!reading && pileNote && (run?.phase === "running" || scan.review) && (
        <p className="text-sm text-gray-400" data-testid="deck-run-pile-note">
          {pileNote}
        </p>
      )}
      {!reading && soft && (
        <p className="text-sm text-gray-400" data-testid="scan-soft">
          {snapMode
            ? `Hold still, getting a sharper picture${
                debug && softScore !== null
                  ? ` (text sharpness ${Math.round(softScore)}, needs ${knobs.TEXT_SHARPNESS_MIN})`
                  : ""
              }.`
            : focusLocked
              ? "The text is too blurry to trust, and focus is held. Put the card where you calibrated, or open Focus and find it again."
              : "The text is too blurry to trust, refocusing. If it stays blurry, move the card a little closer or further away."}
        </p>
      )}
      {!reading && !soft && attempt > 0 && (
        <p className="text-sm text-gray-400">
          Not sure yet, taking another look ({attempt + 1} of {MAX_SCAN_ATTEMPTS}). Hold it still.
        </p>
      )}
      {errorMessage && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-red-400">Scanning failed: {errorMessage}</p>
          <Button type="button" onClick={rescan}>
            Rescan
          </Button>
        </div>
      )}
      {notice && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-yellow-800 dark:text-yellow-300">{notice}</p>
          <Button type="button" onClick={rescan}>
            Rescan
          </Button>
        </div>
      )}

      {modelsReady && noCardLong && !reading && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-400">
          {snapMode ? (
            <span>Can&apos;t see a card outline. Put the card flat with some background around it.</span>
          ) : (
            <>
              <span>Can&apos;t see a card outline. Hold it flat with some background around it, or</span>
              <Button type="button" onClick={() => void startCapture("manual")}>
                Scan now
              </Button>
            </>
          )}
        </div>
      )}

      {(snapMode || snaps.length > 0) && (
        <SnapQueue
          items={snaps}
          debug={debug}
          collectionName={scan.addsTo}
          canAdd={canAdd(scan)}
          undoId={snapUndoId}
          busy={scan.adding || scan.undoing}
          onPick={(itemId, option) => void pickSnap(itemId, option)}
          onUndo={undoSnap}
          onClear={() => dispatchSnap({ type: "clearDone" })}
          onDismiss={(itemId) => dispatchSnap({ type: "drop", id: itemId })}
          onRetry={(itemId) => {
            dispatchSnap({ type: "retry", id: itemId });
            void pumpSnaps();
          }}
          onLater={(itemId, later) => dispatchSnap({ type: "later", id: itemId, later })}
        />
      )}

      {listOpen && view && !lock && matchOptions.length === 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-yellow-800 dark:text-yellow-300">
            Couldn&apos;t match that card. Try again with better light or the card a little closer.
          </p>
          <Button type="button" onClick={rescan}>
            Rescan
          </Button>
        </div>
      )}

      {listOpen && matchOptions.length > 0 && (
        <>
          {!lock && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-gray-400">
                {view?.result?.cardSure
                  ? `It's ${view.result.cardSure.name}. Pick the right printing, or rescan.`
                  : "Not sure about this one. Pick the right card, or rescan."}
              </p>
              <Button type="button" onClick={rescan}>
                Rescan
              </Button>
            </div>
          )}
          <ScanMatches
            query={ocrName ?? ""}
            heading={ocrName ? undefined : "Best matches"}
            matches={matchOptions}
            selectedId={selectedCardId}
            onSelect={(id) => {
              setSelectedCardId(id);
              scan.clearAdded();
            }}
            auth={scan.auth}
            signInUrl={scan.signInUrl}
            collectionName={scan.addsTo}
            onAdd={() => {
              const match = matchOptions.find((option) => option.id === selectedCardId);
              if (!match) return;
              currentCardRef.current = match.id;
              // After an Undo, the banner follows the card picked instead.
              if (lockRef.current) {
                updateLock({ ...lockRef.current, option: match, autoAdded: false, undone: false });
              }
              void scan.add(match);
              // Training log: the card picked from this list (once per scan
              // and card, so "Add another copy" doesn't count twice).
              const key = `${view?.id ?? 0}:${match.id}`;
              if (debug && view && loggedRef.current !== key) {
                loggedRef.current = key;
                logScan({
                  how: "picked",
                  chosen: match.id,
                  confident: view.result?.confident ?? false,
                  ...scanForLog(view, encodeSymbol),
                });
              }
            }}
            adding={scan.adding}
            addedName={lock?.autoAdded && !lock.undone ? null : scan.addedName}
            onScanNext={scanNext}
            error={scan.addError}
          />
        </>
      )}

      {debug && <ScoringTuner />}

      {debug && lastScan && (
        <details className="text-sm text-gray-400">
          <summary className="cursor-pointer">Debug: what the scanner saw</summary>
          <div className="mt-2 flex flex-col gap-2">
            {lastScan.flatCard && (
              // A data URL from our own canvas, so next/image adds nothing here.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastScan.flatCard} alt="Flattened card sent to the matcher" className="max-w-xs" />
            )}
            {lastScan.looseCard && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastScan.looseCard} alt="Wider crop the text reader falls back to" className="max-w-xs" />
            )}
            {lastScan.frame && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastScan.frame} alt="Camera frame the card came from" className="max-w-md" />
            )}
            {lastScan.detection && (
              <p>
                Corners:{" "}
                <code>
                  {lastScan.detection.quad.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" ")}
                </code>
              </p>
            )}
            {lastScan.textSharpness !== null && (
              <p data-testid="scan-text-sharpness">
                Text sharpness: <code>{Math.round(lastScan.textSharpness)}</code> (needs{" "}
                {knobs.TEXT_SHARPNESS_MIN}; a sharp webcam picture is about 300+)
              </p>
            )}
            <p>
              Detector: <code>{lastScan.detection?.source ?? "no card"}</code>
              {loadState.status === "ready" && (
                <>
                  {" "}
                  (loaded: <code>{loadState.detectorKinds.join(", ") || "none"}</code>, OCR{" "}
                  {loadState.ocr ? "on" : "off"})
                </>
              )}
            </p>
            <p>
              Ranking: <code>{lastScan.result?.confident ? "confident" : "not sure"}</code>
            </p>
            {lastScan.server && (
              <ol className="list-decimal pl-5">
                {lastScan.server.matches.slice(0, 5).map((match) => (
                  <li key={`${match.card.id}:${match.face}`}>
                    {match.card.name} ({printingDetail(match.card) ?? "?"}):{" "}
                    <code>{match.similarity.toFixed(3)}</code>
                  </li>
                ))}
              </ol>
            )}
            {lastScan.result?.candidates[0] && (
              <p>
                Top pick: <code>{lastScan.result.candidates[0].score.toFixed(3)}</code> (
                {lastScan.result.candidates[0].reasons.join(", ")})
              </p>
            )}
            {lastScan.setSymbol ? (
              <SetSymbolDebug symbol={lastScan.setSymbol} />
            ) : (
              <p data-testid="debug-set-symbol">Set symbol: not read</p>
            )}
            {lastScan.result && lastScan.result.candidates.length > 0 && (
              <SignalBreakdown candidates={lastScan.result.candidates.slice(0, DEBUG_SIGNAL_CANDIDATES)} />
            )}
            <p>
              Raw title OCR: <code>{JSON.stringify(lastScan.ocr?.rawTitle ?? "")}</code>
            </p>
            <p>
              Raw collector OCR: <code>{JSON.stringify(lastScan.ocr?.rawCollector ?? "")}</code>
            </p>
            <p>
              Collector read: <code>{JSON.stringify(lastScan.ocr?.collector ?? null)}</code>
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
