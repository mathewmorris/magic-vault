/**
 * A log of scans for training the scorecard (docs/scanner-scoring.md,
 * "Teaching it"). Kept in this browser only, never sent anywhere: each card
 * added keeps what every candidate scored on each cue and which card was the
 * one kept. Download it from the tuning panel and run
 * `node scripts/fit-scorecard.mjs <file>` to see what the cues are worth.
 */

import type { RecognitionCandidate, SignalName } from "./fuse";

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

export function toLoggedCandidate(candidate: RecognitionCandidate): LoggedCandidate {
  const { card } = candidate;
  return {
    id: card.id,
    name: card.name,
    printing: [card.set, card.collector_number].filter(Boolean).join(" "),
    score: round(candidate.score),
    similarity: candidate.similarity === null ? null : round(candidate.similarity),
    cues: cueValues(candidate),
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
  try {
    storage()?.setItem(SCAN_LOG_KEY, JSON.stringify(entries.slice(-MAX_LOG_ENTRIES)));
  } catch {
    // Storage full or blocked: the log is a nice-to-have.
  }
}

/** Log a kept card. Candidates are the ranking it was picked from. */
export function logScan(entry: Omit<ScanLogEntry, "at" | "candidates"> & { candidates: RecognitionCandidate[] }): void {
  if (entry.candidates.length === 0) return;
  writeScanLog([
    ...readScanLog(),
    { ...entry, at: new Date().toISOString(), candidates: entry.candidates.map(toLoggedCandidate) },
  ]);
}

/** Undo took the last kept card back out. */
export function markLastUndone(): void {
  const entries = readScanLog();
  const last = entries[entries.length - 1];
  if (!last) return;
  last.undone = true;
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
  const kept = entries.filter((e) => !e.undone);
  return {
    kept: kept.length,
    picked: kept.filter((e) => e.how === "picked").length,
    // Picked something other than the scanner's top card: the most useful rows.
    corrected: kept.filter((e) => e.candidates[0]?.id !== e.chosen).length,
  };
}
