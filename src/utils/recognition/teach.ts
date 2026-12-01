/**
 * Teaching the scanner part by part (docs/scanner-scoring.md, "Teaching it").
 *
 * Every card kept is a labelled example with no extra work: the card kept
 * says what each part of the card should have read. So each logged scan
 * (scanLog.ts) is checked part by part (did the name, set, number, year...
 * read match the card kept?) and those checks add up to a report card per
 * part. Pure functions only, so the fit script can use them too: no "~"
 * imports here.
 */

import { nameSimilarity, scoreCardName } from "../scan/fuzzyMatch";
import { knobs } from "./scoringConfig";
import type { CardFacts, LoggedCandidate, PartReads, ScanLogEntry } from "./scanLog";

/** The parts of the card the scanner reads, each checked on its own. */
export const PARTS = ["name", "set", "number", "year", "foil", "symbol", "rarity", "border"] as const;
export type PartName = (typeof PARTS)[number];

export const PART_LABELS: Record<PartName, string> = {
  name: "Name",
  set: "Set code",
  number: "Collector number",
  year: "Copyright year",
  foil: "Foil mark",
  symbol: "Set symbol",
  rarity: "Rarity",
  border: "Border",
};

/**
 * right: the read fits the card kept. wrong: it doesn't. unread: the part
 * read nothing. unknown: something was read but there's nothing to check it
 * against (an older log, or the card's data doesn't say).
 */
export type PartVerdict = "right" | "wrong" | "unread" | "unknown";

export type PartCheck = {
  verdict: PartVerdict;
  /** What it read, in words, or null when nothing was. */
  read: string | null;
  /** What the card kept says it should be, in words, or null when unknown. */
  expected: string | null;
};

/** The entries that say something: kept, not undone, the kept card among the candidates. */
export function labelledEntries(entries: ScanLogEntry[]): ScanLogEntry[] {
  return entries.filter((e) => !e.undone && !e.notListed && e.candidates.some((c) => c.id === e.chosen));
}

export function keptCandidate(entry: ScanLogEntry): LoggedCandidate | null {
  return entry.candidates.find((c) => c.id === entry.chosen) ?? null;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

/** "0157" and "157" are the same collector number. */
function normalizeNumber(value: string | null | undefined): string | null {
  const trimmed = clean(value)?.replace(/^0+(?=\d)/, "");
  return trimmed ? trimmed : null;
}

/**
 * How far a title read is this card's name, the way fuse.ts scores it: each
 * face counts, and a read with a word or two of noise past the name counts a
 * little less.
 */
export function nameReadScore(read: string, name: string, faces: string[] = []): number {
  let best = scoreCardName(read, name);
  for (const face of [name, ...faces]) {
    best = Math.max(best, nameSimilarity(read, face));
    const words = read.trim().split(/\s+/);
    const length = face.trim().split(/\s+/).length;
    if (words.length > length) {
      best = Math.max(best, nameSimilarity(words.slice(0, length).join(" "), face) * knobs.NAME_EXTRA_WORDS);
    }
  }
  return best;
}

const LETTER_RARITY: Record<string, string> = { C: "common", U: "uncommon", R: "rare", M: "mythic", S: "special" };
const RARITY_LADDER = ["common", "uncommon", "rare", "mythic"];
/** Rarity colours on the set symbol started with Exodus. */
const RARITY_COLOURS_FROM = "1998-06-15";

function cardRarity(facts: CardFacts): string | null {
  const rarity = clean(facts.rarity);
  return rarity === "bonus" ? "special" : rarity;
}

function hasRarityColour(facts: CardFacts): boolean {
  if (facts.frame === "1993") return false;
  if (facts.frame === "1997") return !facts.released || facts.released >= RARITY_COLOURS_FROM;
  return true;
}

function check(read: string | null, expected: string | null, fits: boolean | null): PartCheck {
  if (read === null) return { verdict: "unread", read, expected };
  if (fits === null) return { verdict: "unknown", read, expected };
  return { verdict: fits ? "right" : "wrong", read, expected };
}

/** One part's read against the card kept. */
export function checkPart(part: PartName, reads: PartReads, card: LoggedCandidate): PartCheck {
  const facts: CardFacts | null = card.facts ?? null;
  switch (part) {
    case "name": {
      const read = reads.name?.trim() ? reads.name.trim() : null;
      const fits = read ? nameReadScore(read, card.name, facts?.faces) >= knobs.NAME_AGREES : null;
      return check(read, card.name, fits);
    }
    case "set": {
      const read = clean(reads.set);
      const set = clean(facts?.set);
      // Tokens print their parent set's code ("NEO") but are filed under "tneo".
      const fits = read && set ? set === read || set === `t${read}` : null;
      return check(read?.toUpperCase() ?? null, set?.toUpperCase() ?? null, fits);
    }
    case "number": {
      const read = normalizeNumber(reads.number);
      const number = normalizeNumber(facts?.number);
      return check(read, number, read && number ? read === number : null);
    }
    case "year": {
      const read = typeof reads.year === "number" ? reads.year : null;
      const year = facts?.year ?? null;
      // Sets print the year before they come out: © 2011 fits a 2011 or 2012 release.
      const fits = read !== null && year !== null ? year === read || year === read + 1 : null;
      return check(read === null ? null : `© ${read}`, year === null ? null : `released ${year}`, fits);
    }
    case "foil": {
      const read = reads.foil ?? null;
      const finishes = facts?.finishes?.length ? facts.finishes : null;
      // The card kept says which finishes it comes in, not which one this
      // copy is, so only a mark the printing can't have counts as wrong.
      const fits = read && finishes
        ? read === "nonfoil"
          ? finishes.includes("nonfoil")
          : finishes.some((f) => f !== "nonfoil")
        : null;
      return check(read, finishes ? finishes.join(", ") : null, fits);
    }
    case "symbol": {
      const symbol = reads.symbol ?? null;
      // A best fit under the match line didn't recognise anything.
      const read = symbol && symbol.score >= knobs.SYMBOL_MATCH ? symbol.set.toLowerCase() : null;
      const set = clean(facts?.set);
      // The 1993 frame has no set symbol.
      const fits = read && set && facts?.frame !== "1993" ? read === set : null;
      return check(read?.toUpperCase() ?? null, set?.toUpperCase() ?? null, fits);
    }
    case "rarity": {
      const actual = facts ? cardRarity(facts) : null;
      const letter = reads.rarityLetter ? LETTER_RARITY[reads.rarityLetter.toUpperCase()] : undefined;
      if (letter) {
        // An S is printed on some cards filed under another rarity: no evidence either way.
        const fits = actual ? (letter === "special" && actual !== "special" ? null : letter === actual) : null;
        return check(letter, actual, fits);
      }
      const colour = clean(reads.rarityColour);
      const fits =
        colour && actual && facts && hasRarityColour(facts) && RARITY_LADDER.includes(actual) ? colour === actual : null;
      return check(colour, actual, fits);
    }
    case "border": {
      const read = clean(reads.border);
      const border = clean(facts?.border);
      return check(read, border, read && border ? read === border : null);
    }
  }
}

/** Every part of one logged scan, checked against the card kept. Null when the entry can't teach anything. */
export function labelScan(entry: ScanLogEntry): Record<PartName, PartCheck> | null {
  const kept = keptCandidate(entry);
  if (!kept || entry.undone === true || entry.notListed === true || !entry.reads) return null;
  return Object.fromEntries(PARTS.map((part) => [part, checkPart(part, entry.reads!, kept)])) as Record<
    PartName,
    PartCheck
  >;
}

export type PartScore = {
  part: PartName;
  right: number;
  wrong: number;
  unread: number;
  /** Read, but nothing to check it against. */
  unknown: number;
};

/** How many scans the report card looks back over by default. */
export const REPORT_SCANS = 50;

/**
 * The report card: over the last `last` labelled scans, how often each part
 * read right. Only entries logged with their reads count.
 */
export function partReport(entries: ScanLogEntry[], last = REPORT_SCANS): { scans: number; parts: PartScore[] } {
  const labelled = labelledEntries(entries)
    .filter((e) => e.reads)
    .slice(-last);
  const parts = PARTS.map((part) => ({ part, right: 0, wrong: 0, unread: 0, unknown: 0 }));
  for (const entry of labelled) {
    const labels = labelScan(entry);
    if (!labels) continue;
    parts.forEach((score) => score[labels[score.part].verdict]++);
  }
  return { scans: labelled.length, parts };
}

/** Fewest checked reads before a part can be called the weakest. */
export const WEAKEST_MIN_READS = 3;

/**
 * The part to teach next: the lowest share right among parts read at least
 * WEAKEST_MIN_READS times and wrong at least once. Ties go to the one wrong
 * more often. Null when nothing's wrong yet.
 */
export function weakestPart(parts: PartScore[]): PartScore | null {
  let weakest: PartScore | null = null;
  let weakestShare = Infinity;
  for (const score of parts) {
    const checked = score.right + score.wrong;
    if (checked < WEAKEST_MIN_READS || score.wrong === 0) continue;
    const share = score.right / checked;
    if (share < weakestShare || (share === weakestShare && score.wrong > (weakest?.wrong ?? 0))) {
      weakest = score;
      weakestShare = share;
    }
  }
  return weakest;
}

/** How many parts of a scan read wrong: for the recent scans list. */
export function wrongParts(entry: ScanLogEntry): PartName[] {
  const labels = labelScan(entry);
  return labels ? PARTS.filter((part) => labels[part].verdict === "wrong") : [];
}
