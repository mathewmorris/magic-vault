/**
 * A log of scans for training the scorecard (docs/scanner-scoring.md,
 * "Teaching it"). Kept in this browser only, never sent anywhere: each card
 * added keeps what every candidate scored on each cue and which card was the
 * one kept. Download it from the tuning panel and run
 * `npm run scan:fit -- <file>` to see what the cues are worth.
 *
 * Each entry also keeps what every part of the card read (name, set, number,
 * year...) and a few facts about each candidate printing, so teach.ts can
 * check each part against the card kept, part by part.
 */

import type { ScanCard } from "~/server/api/routers/scan";
import type { CardOcrResult } from "./ocr";
import type { SetSymbolOutcome } from "./orientation";
import { isDigitalOnly } from "./printingCues";
import type { RecognitionCandidate, RecognitionResult, SignalName } from "./fuse";

export const SCAN_LOG_KEY = "magic-vault:scan:log";
/** Oldest entries drop off past this, so the log can't fill the browser's storage. */
export const MAX_LOG_ENTRIES = 2000;

/** Every cue, in a fixed order: the columns of the training file. */
export const LOG_SIGNALS: readonly SignalName[] = ["image", "name", "collector", "year", "symbol", "rarity", "border", "foil", "type", "frame"];

export type LoggedCandidate = {
  id: string;
  name: string;
  printing: string;
  score: number;
  /** Image similarity, or null when there was no picture to compare. */
  similarity: number | null;
  /**
   * Per cue: agreement times quality (-1..1), the strongest when a cue read
   * more than once, or null when the cue wasn't read for this candidate.
   */
  cues: Partial<Record<SignalName, number | null>>;
  /** What this printing is, to check each part's read against. Absent in older logs. */
  facts?: CardFacts;
};

/** The few things about a printing that the parts are checked against. */
export type CardFacts = {
  set?: string | null;
  number?: string | null;
  /** Release year. */
  year?: number | null;
  /** Release date ("2011-07-15"), for whether the symbol's colour shows rarity. */
  released?: string | null;
  rarity?: string | null;
  finishes?: string[] | null;
  border?: string | null;
  frame?: string | null;
  /** Each face's name, for cards with more than one. */
  faces?: string[];
};

/** What each part of the card read, as read. Null or absent: not read. */
export type PartReads = {
  name?: string | null;
  set?: string | null;
  number?: string | null;
  /** The last copyright year on the bottom line. */
  year?: number | null;
  foil?: "foil" | "nonfoil" | null;
  /** The best-fitting set symbol among the candidates' sets, and how well it fit (0..1). */
  symbol?: { set: string; score: number } | null;
  /** The rarity letter on the collector line (C, U, R, M, S...). */
  rarityLetter?: string | null;
  /** The set symbol's colour. */
  rarityColour?: string | null;
  border?: string | null;
};

export type ScanLogEntry = {
  at: string;
  /** "auto": the scanner was sure and added it; "picked": chosen from the list. */
  how: "auto" | "picked";
  /** The card kept. */
  chosen: string;
  /** Whether the scanner was sure at the time. */
  confident: boolean;
  /** Undo took the card back out, so this one says nothing about what was right. */
  undone?: boolean;
  /**
   * The set symbol's outline as read off the card (setSymbol.ts encodeSymbol),
   * for training the symbol matcher on real photos. Absent when none was read.
   */
  symbol?: string;
  /** What each part read. Absent in older logs. */
  reads?: PartReads;
  /** Fixed in the Teach view: the card first kept, before `chosen` was changed. */
  relabelledFrom?: string;
  /** Teach view: the right card isn't among the candidates, so this one can't teach anything. */
  notListed?: boolean;
  candidates: LoggedCandidate[];
};

export function cueValues(candidate: RecognitionCandidate): Partial<Record<SignalName, number | null>> {
  const cues: Partial<Record<SignalName, number | null>> = {};
  for (const signal of LOG_SIGNALS) {
    const read = candidate.signals.filter((e) => e.signal === signal).map((e) => e.agreement * e.quality);
    cues[signal] = read.length > 0 ? round(read.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))) : null;
  }
  return cues;
}

type FactFields = {
  border_color?: string | null;
  finishes?: unknown;
  frame?: string | null;
  released_at?: string | null;
};

export function cardFacts(card: ScanCard): CardFacts {
  const { border_color, finishes, frame, released_at } = card as ScanCard & FactFields;
  const year = released_at ? Number(released_at.slice(0, 4)) : NaN;
  const faces = Array.isArray(card.card_faces)
    ? (card.card_faces as { name?: unknown }[]).map((f) => (typeof f?.name === "string" ? f.name : "")).filter(Boolean)
    : [];
  return {
    set: card.set ?? null,
    number: card.collector_number ?? null,
    year: Number.isFinite(year) ? year : null,
    released: released_at ?? null,
    rarity: card.rarity ?? null,
    finishes: Array.isArray(finishes) ? finishes.filter((f): f is string => typeof f === "string") : null,
    border: border_color ?? null,
    frame: frame ?? null,
    ...(faces.length > 1 ? { faces } : {}),
  };
}

export function toLoggedCandidate(candidate: RecognitionCandidate): LoggedCandidate {
  const { card } = candidate;
  return {
    id: card.id,
    name: card.name,
    printing: [card.set, card.collector_number].filter(Boolean).join(" "),
    score: round(candidate.score),
    similarity: candidate.similarity === null ? null : round(candidate.similarity),
    cues: cueValues(candidate),
    facts: cardFacts(card),
  };
}

/** The set whose symbol fits the outline read best (digital-only sets never), or null. */
function bestSymbol(read: SetSymbolOutcome | null | undefined): PartReads["symbol"] {
  let best: { set: string; score: number } | null = null;
  for (const [set, score] of Object.entries(read?.scores ?? {})) {
    if (isDigitalOnly({ set })) continue;
    if (!best || score > best.score) best = { set, score: round(score) };
  }
  return best;
}

/** What each part of the card read, from a scan's OCR, symbol and colour reads. */
export function partReads(scan: {
  ocr?: CardOcrResult | null;
  setSymbol?: SetSymbolOutcome | null;
  result?: RecognitionResult | null;
}): PartReads {
  const { ocr, setSymbol, result } = scan;
  const collector = ocr?.collector ?? null;
  return {
    name: ocr?.name ?? null,
    set: collector?.setCode ?? null,
    number: collector?.collectorNumber ?? ocr?.bottom?.collectorNumber ?? null,
    year: ocr?.bottom?.year ?? null,
    foil: collector?.foilMark ?? null,
    symbol: bestSymbol(setSymbol),
    rarityLetter: collector?.rarity ?? null,
    rarityColour: result?.colours?.rarityColour?.value ?? null,
    border: result?.colours?.border?.value ?? null,
  };
}

/** Everything logScan needs from a scan, minus how it was kept. */
export type ScanForLog = {
  candidates: RecognitionCandidate[];
  reads: PartReads;
  symbol?: string;
};

/**
 * The pieces of a scan the log keeps. `encode` turns the symbol outline into
 * text (setSymbol.ts encodeSymbol), passed in so this file stays light.
 */
export function scanForLog(
  scan: { ocr?: CardOcrResult | null; setSymbol?: SetSymbolOutcome | null; result?: RecognitionResult | null },
  encode?: (mask: SetSymbolOutcome["mask"]) => string,
): ScanForLog {
  return {
    candidates: scan.result?.candidates ?? [],
    reads: partReads(scan),
    ...(scan.setSymbol && encode ? { symbol: encode(scan.setSymbol.mask) } : {}),
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readScanLog(): ScanLogEntry[] {
  try {
    const raw = storage()?.getItem(SCAN_LOG_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ScanLogEntry[]) : [];
  } catch {
    return [];
  }
}

function writeScanLog(entries: ScanLogEntry[]): void {
  let kept = entries.slice(-MAX_LOG_ENTRIES);
  // Storage full: drop the oldest half and try again, so new scans still get in.
  while (kept.length > 0) {
    try {
      storage()?.setItem(SCAN_LOG_KEY, JSON.stringify(kept));
      return;
    } catch {
      if (kept.length === 1) return;
      kept = kept.slice(Math.floor(kept.length / 2));
    }
  }
}

/**
 * Log a kept card. Candidates are the ranking it was picked from. Returns the
 * entry's `at`, to find it again (relabelScan, markUndone), or null if nothing
 * was logged.
 */
export function logScan(
  entry: Omit<ScanLogEntry, "at" | "candidates"> & { candidates: RecognitionCandidate[] },
): string | null {
  if (entry.candidates.length === 0) return null;
  const at = new Date().toISOString();
  writeScanLog([...readScanLog(), { ...entry, at, candidates: entry.candidates.map(toLoggedCandidate) }]);
  return at;
}

/**
 * Teach view: the card kept was wrong. `chosen` becomes the right one (one of
 * the candidates), or with null the entry is marked as not listed and stops
 * counting. The first card kept is remembered. Entries are found by `at`.
 */
export function relabelScan(at: string, chosen: string | null): ScanLogEntry[] {
  const entries = readScanLog();
  const entry = entries.find((e) => e.at === at);
  if (!entry) return entries;
  if (chosen === null) {
    entry.notListed = true;
  } else if (entry.candidates.some((c) => c.id === chosen)) {
    if (chosen !== entry.chosen) {
      entry.relabelledFrom ??= entry.chosen;
      entry.chosen = chosen;
    }
    delete entry.notListed;
  }
  writeScanLog(entries);
  return entries;
}

/** Undo took the last kept card back out. */
export function markLastUndone(): void {
  const entries = readScanLog();
  const last = entries[entries.length - 1];
  if (!last) return;
  last.undone = true;
  writeScanLog(entries);
}

/** One logged card was taken back out (a deck run guess sent to check later). Entries are found by `at`. */
export function markUndone(at: string): void {
  const entries = readScanLog();
  const entry = entries.find((e) => e.at === at);
  if (!entry) return;
  entry.undone = true;
  writeScanLog(entries);
}

export function clearScanLog(): void {
  try {
    storage()?.removeItem(SCAN_LOG_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** How many kept cards are logged, and how many of those were picked from the list. */
export function scanLogCounts(entries: ScanLogEntry[]): { kept: number; picked: number; corrected: number } {
  const kept = entries.filter((e) => !e.undone && !e.notListed);
  return {
    kept: kept.length,
    picked: kept.filter((e) => e.how === "picked").length,
    // Picked something other than the scanner's top card: the most useful rows.
    corrected: kept.filter((e) => e.candidates[0]?.id !== e.chosen).length,
  };
}
