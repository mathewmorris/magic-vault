/**
 * Cues that tell printings of one card apart by when they were printed:
 *
 *  - Paper or not: a few sets only ever existed on Magic Online or Arena. A
 *    camera is pointed at paper, so those printings are never what it sees.
 *  - Frame era: the 1993/1997 frames (to 2003), the 2003 frame (8th Edition
 *    to M14) and the 2015 frame (M15 on). Scryfall's `frame` says which;
 *    rows synced before that column fall back to the release date.
 *  - Type line wording: the type line printed on the card against the card's
 *    current (Oracle) one. Creature types have been updated since (most of
 *    them with Lorwyn's Grand Creature Type Update in 2007), so a printed
 *    "Creature — Goblin" on a card that's "Creature — Goblin Warrior" now
 *    says the printing came before the update. "Summon" says before 6th
 *    Edition.
 *
 * Pure TypeScript, unit tested in printingCues.test.ts.
 */

import { nameSimilarity } from "~/utils/scan/fuzzyMatch";

type PrintingFields = {
  set?: string | null;
  frame?: string | null;
  released_at?: string | null;
  type_line?: string | null;
  card_faces?: unknown;
};

// ---------------------------------------------------------------------------
// Paper

/**
 * Scryfall sets that are digital only (Magic Online and Arena). Alchemy sets
 * (y22, ymid, ...) are matched by their shape below.
 */
export const DIGITAL_ONLY_SETS: ReadonlySet<string> = new Set([
  "prm", // Magic Online Promos
  "vma", // Vintage Masters
  "tpr", // Tempest Remastered
  "me1",
  "me2",
  "me3",
  "me4", // Masters Edition I to IV
  "pz1",
  "pz2", // Treasure Chests
  "td0",
  "td2", // Magic Online Theme Decks
  "ha1",
  "ha2",
  "ha3",
  "ha4",
  "ha5",
  "ha6",
  "ha7", // Historic Anthologies
  "akr", // Amonkhet Remastered
  "klr", // Kaladesh Remastered
  "ana",
  "anb", // Arena starter decks
  "j21", // Jumpstart: Historic Horizons
  "sir", // Shadows over Innistrad Remastered
  "sis",
  "ea1",
  "ea2",
  "ea3", // Explorer Anthologies
]);

/** Whether a printing only exists on Magic Online or Arena. */
export function isDigitalOnly(card: Pick<PrintingFields, "set">): boolean {
  const code = card.set?.trim().toLowerCase() ?? "";
  if (!code) return false;
  if (DIGITAL_ONLY_SETS.has(code)) return true;
  // Alchemy: y22, y23, ymid, yneo, ...
  return /^y(\d{2}|[a-z]{3})$/.test(code);
}

// ---------------------------------------------------------------------------
// Frame era

export type FrameEra = "old" | "2003" | "2015" | "future";

/** 8th Edition, the first card in the 2003 frame. */
const FRAME_2003_FROM = "2003-07-28";
/** Magic 2015, the first card in the 2015 frame. */
const FRAME_2015_FROM = "2014-07-18";

/** The printing's frame era, and whether it came from Scryfall (sure) or the release date (a guess). */
export function cardFrameEra(card: PrintingFields): { era: FrameEra; inferred: boolean } | null {
  const frame = card.frame?.trim();
  if (frame === "1993" || frame === "1997") return { era: "old", inferred: false };
  if (frame === "2003") return { era: "2003", inferred: false };
  if (frame === "2015") return { era: "2015", inferred: false };
  if (frame === "future") return { era: "future", inferred: false };
  const released = card.released_at?.slice(0, 10);
  if (!released || !/^\d{4}-\d{2}-\d{2}$/.test(released)) return null;
  // Promos and reprint sets keep older frames now and then, so this is a guess.
  if (released < FRAME_2003_FROM) return { era: "old", inferred: true };
  if (released < FRAME_2015_FROM) return { era: "2003", inferred: true };
  return { era: "2015", inferred: true };
}

/**
 * The frame era the card in front of the camera has, from what OCR read: a
 * set code on the collector line is the 2015 frame; otherwise the last
 * copyright year (sets print the year before they come out, so © 2002 is
 * old frame and © 2003 is 8th Edition's). Null when neither was read.
 */
export function readFrameEra(read: { setCode?: string | null; printedYear?: number | null }): FrameEra | null {
  if (read.setCode) return "2015";
  const year = read.printedYear;
  if (!year) return null;
  if (year <= 2002) return "old";
  if (year <= 2013) return "2003";
  return "2015";
}

// ---------------------------------------------------------------------------
// Type line

/** The update that rewrote most creature types (Lorwyn, released this day). */
export const TYPE_UPDATE_DATE = "2007-10-12";
/** 6th Edition, which replaced "Summon" with "Creature". */
const SUMMON_UNTIL = "1999-04-21";

export type TypeLineRead = {
  /** The words before the dash ("Creature", "Legendary Creature", "Summon"). */
  types: string[];
  /** The words after it ("Goblin"), empty when there's no dash. */
  subtypes: string[];
};

function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z'-]/g, ""))
    .filter((word) => word.length >= 2);
}

/**
 * The type line as read by OCR. The dash comes back as —, –, - or ~ (or a
 * stray character between spaces); anything before the first type word is
 * noise from the frame.
 */
export function parseTypeLine(raw: string): TypeLineRead | null {
  const line = raw.replace(/\s+/g, " ").trim();
  if (!line) return null;
  const split = /\s[—–\-~=_]{1,2}\s|[—–]/.exec(line);
  const before = split ? line.slice(0, split.index) : line;
  const after = split ? line.slice(split.index + split[0].length) : "";
  const types = words(before);
  if (types.length === 0) return null;
  return { types, subtypes: words(after) };
}

/** The card's current type line for the face read (DFCs keep one per face). */
function oracleTypeLine(card: PrintingFields, face: number): string | null {
  const faces = Array.isArray(card.card_faces) ? (card.card_faces as { type_line?: unknown }[]) : null;
  const own = faces?.[face]?.type_line;
  if (typeof own === "string" && own) return own;
  const whole = card.type_line ?? null;
  if (!whole) return null;
  const parts = whole.split(" // ");
  return parts[face] ?? parts[0] ?? null;
}

function sameWord(a: string, b: string): boolean {
  return nameSimilarity(a.toLowerCase(), b.toLowerCase()) >= 0.75;
}

export type TypeLineCue = {
  /** -1..1, as a SignalEvidence agreement. */
  agreement: number;
  detail: string;
};

/**
 * What the printed type line says about this printing:
 *  - "Summon ...": agrees before 6th Edition, contradicts after.
 *  - printed subtypes a strict part of today's (Goblin vs Goblin Warrior):
 *    agrees before Lorwyn's type update, contradicts after.
 *  - the same subtypes as today: a printing from before the update would
 *    most likely read differently only if its types changed, which isn't
 *    known, so this says nothing.
 * Null when there's nothing to compare.
 */
export function typeLineCue(card: PrintingFields, face: number, read: TypeLineRead | null): TypeLineCue | null {
  if (!read) return null;
  const released = card.released_at?.slice(0, 10);
  if (!released) return null;

  if (read.types.some((word) => sameWord(word, "Summon"))) {
    const before = released < SUMMON_UNTIL;
    return {
      agreement: before ? 0.8 : -0.8,
      detail: before ? `"Summon" fits ${released.slice(0, 4)}` : `"Summon" is before 1999, printed ${released.slice(0, 4)}`,
    };
  }

  const oracle = oracleTypeLine(card, face);
  if (!oracle || read.subtypes.length === 0) return null;
  const dash = oracle.indexOf("—");
  if (dash < 0) return null;
  const today = words(oracle.slice(dash + 1));
  if (today.length === 0) return null;
  // Every word read is one of today's (else it's a misread or another card).
  if (!read.subtypes.every((word) => today.some((t) => sameWord(word, t)))) return null;
  const missing = today.filter((t) => !read.subtypes.some((word) => sameWord(word, t)));
  if (missing.length === 0) return null;
  const printed = read.subtypes.join(" ");
  const before = released < TYPE_UPDATE_DATE;
  return {
    agreement: before ? 1 : -1,
    detail: before
      ? `"${printed}", before the 2007 type update`
      : `"${printed}" is pre-2007 wording, printed ${released.slice(0, 4)}`,
  };
}
