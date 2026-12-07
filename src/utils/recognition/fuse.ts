/**
 * Judge a scanned card the way a person does: look at several independent
 * cues, weigh each by how well it could be read, and only be sure when more
 * than one of them points the same way and nothing clear points elsewhere.
 *
 * The cues ("signals"):
 *
 *  - image: embedding matches from the server (scan.match), i.e. what the
 *    card looks like. Good at telling cards apart, bad at telling apart
 *    reprints that share art, since those look identical.
 *  - name: the name OCR read off the title bar. Often right, sometimes garbage.
 *  - collector: the set code and collector number OCR read off the bottom left.
 *    When it reads cleanly it names the exact printing, which is the one thing
 *    the image can't do for reprints. Pre-2015 cards don't have one.
 *  - rarity: the rarity letter on the collector line (C/U/R/M/S) and the
 *    colour of the set symbol, each compared with the printing's rarity.
 *  - border: the border colour, compared with the printing's border_color.
 *  - foil: the star (foil) or dot (non-foil) between set code and language,
 *    compared with the finishes the printing came in.
 *
 * Each candidate printing carries one SignalEvidence per cue that was read:
 * `agreement` from -1 (contradicts this card) to 1 (agrees), and `quality`
 * from 0 to 1 for how readable the cue was. A cue that wasn't read, or a card
 * field that's missing, gives no evidence at all, never negative evidence.
 *
 * Score for each candidate printing (the ranking):
 *
 *   score = similarity                    (cosine, 0..1, from the embedding)
 *         + NAME_WEIGHT * nameAgreement   (0..1, from the OCR'd name, scaled
 *                                          down when tesseract was unsure)
 *         + EXACT_PRINTING_BONUS          (set AND number match the OCR)
 *      or + SET_BONUS                     (only the set matches)
 *         + LANG_BONUS                    (OCR'd language matches the row)
 *         + small cue bonuses/penalties   (rarity, border, foil; see below)
 *
 * nameAgreement ramps linearly from 0 at NAME_FLOOR to 1 at a perfect read,
 * so a half-right OCR name adds nothing and can't drag a wrong card up. A bad
 * OCR read never subtracts: OCR misses far more often than the embedding.
 *
 * The exact printing bonus is large on purpose: two printings with the same
 * art differ by a hair in similarity, and a clean collector read is the best
 * signal between them. It can't promote an unrelated card on its own because
 * the server's printing lookup is only added when its name agrees with the
 * top image match or the OCR'd name (see below).
 *
 * Rarity, border and foil cues each add `BONUS * agreement * quality` when
 * they agree, and subtract `PENALTY * |agreement| * quality` when they
 * contradict, but only when the cue read cleanly (quality >= SIGNAL_QUALITY).
 * They're small: enough to separate two printings that share art (a clean
 * mythic symbol beats a common on a hair of similarity), never enough to
 * overrule a clear image match of a different card.
 *
 * Confidence rule. The top candidate is confident when nothing clearly
 * contradicts it (no signal with quality >= SIGNAL_QUALITY and agreement <=
 * SIGNAL_CONTRADICTS) and either:
 *
 *   a. it leads the runner-up by CONFIDENT_MARGIN and at least
 *      CONFIDENT_SIGNALS of the independent signals (image, name, collector;
 *      COUNTED_SIGNALS) agree with it at good quality (agreement >=
 *      SIGNAL_AGREES and quality >= SIGNAL_QUALITY). The image agrees from
 *      CONFIDENT_SIMILARITY up. Rarity, border and foil only narrow things
 *      down a little, so they never count toward the two, but any of them
 *      can veto; or
 *   b. it's the exact printing the collector line names and its name agrees
 *      (OCR'd name or the top image match). That path is unchanged; or
 *   c. the image alone is very sure (similarity >= IMAGE_ALONE_SIMILARITY,
 *      lead >= IMAGE_ALONE_MARGIN) and no other candidate is a printing of
 *      the same card. That keeps old cards with no collector line, and scans
 *      where OCR read nothing, from always asking, while reprints that share
 *      art still need something read off the card.
 *
 * The constants are first guesses, picked by reasoning about the ranges
 * each signal takes, not tuned on real scans yet. They're exported so the
 * tests pin the behavior that matters (who wins) rather than exact numbers.
 */

import type { ScanCard } from "~/server/api/routers/scan";
import { normalizeName } from "~/utils/scan/cleanOcrText";
import { nameSimilarity, scoreCardName } from "~/utils/scan/fuzzyMatch";
import {
  cardFrameEra,
  isDigitalOnly,
  readFrameEra,
  typeLineCue,
  type TypeLineRead,
} from "./printingCues";
import type { CollectorInfo, FoilMark } from "./collectorLine";

// Every number the ranking uses lives in ./scoringConfig.ts, with what it
// does in plain words; docs/scanner-scoring.md explains how they combine.
export * from "./scoringConfig";
import {
  MAX_CANDIDATES,
  COUNTED_SIGNALS,
  FINISH_ONLY_OPTION_CONFIDENCE,
  FINISH_FROM_MARK_CONFIDENCE,
  FINISH_MARK_UNCHECKED_CONFIDENCE,
  FINISH_DEFAULT_CONFIDENCE,
  type SignalName,
  knobs,
} from "./scoringConfig";

export type SignalEvidence = {
  signal: SignalName;
  /** -1..1: negative contradicts this candidate, positive agrees. */
  agreement: number;
  /** 0..1: how readable the cue was. */
  quality: number;
  detail: string;
};

export type RarityValue = "common" | "uncommon" | "rare" | "mythic";
export type BorderValue = "black" | "white" | "borderless" | "silver" | "gold" | "yellow";

export type SuggestedFinish = {
  /** A Scryfall finish: "nonfoil", "foil", "etched", ... */
  finish: string;
  /** 0..1 */
  confidence: number;
  reason: string;
};

export type EmbeddingMatch = { card: ScanCard; face: number; similarity: number };

export type RecognitionCandidate = {
  card: ScanCard;
  /** Which face matched (0 for single-faced cards). */
  face: number;
  /** Cosine similarity of the image, or null when only the printing lookup found it. */
  similarity: number | null;
  /** How well the OCR'd name matches, or null when there was no name. */
  nameScore: number | null;
  score: number;
  reasons: string[];
  /** One entry per cue that was read, in a fixed order (image first). */
  signals: SignalEvidence[];
  suggestedFinish: SuggestedFinish;
};

export type RecognitionResult = {
  candidates: RecognitionCandidate[];
  confident: boolean;
  /**
   * Name first only: the name read is sure which card this is, but nothing
   * read off the card picks one printing of it, so the scanner asks only
   * which printing. Absent otherwise.
   */
  cardSure?: { name: string };
  /**
   * The colour cues as read off the card, for the training log (scanLog.ts).
   * Absent when neither was read.
   */
  colours?: {
    rarityColour: RecognitionInput["rarityColour"] | null;
    border: RecognitionInput["border"] | null;
  };
};

export type RecognitionInput = {
  matches: EmbeddingMatch[];
  printing: ScanCard | null;
  /** The server's printings of the card whose name is closest to the name read (scan.match `named`). */
  named?: ScanCard[];
  /** How sure the server's name pick is (scan.match `namedMatch`). */
  namedMatch?: { similarity: number; next: number | null } | null;
  /**
   * The name finds the card (the scanNameFirst flag): a rough read brings in
   * its printings (NAME_FIND), and the confidence rule f can add one. Off,
   * ranking works as before.
   */
  nameFirst?: boolean;
  /** The last copyright year on an older card's bottom line. */
  printedYear?: number | null;
  ocrName: string | null;
  collector: CollectorInfo | null;
  /** Tesseract's confidence in the name read, 0..1. Scales the name signal's quality. */
  ocrNameConfidence?: number | null;
  /** The set symbol's shape, scored against each candidate set's (see ./setSymbol.ts). */
  setSymbol?: { scores: Record<string, number>; quality: number } | null;
  /** Rarity from the set symbol's colour. */
  rarityColour?: { value: RarityValue; quality: number } | null;
  /** Border colour around the card. */
  border?: { value: BorderValue; quality: number } | null;
  /** The type line read off the card ("Creature — Goblin"), see ./printingCues.ts. */
  typeLine?: TypeLineRead | null;
};

/**
 * Card fields this file reads that ScanCard may not have yet. Read through
 * this narrow type so it compiles before and after they're selected.
 */
type CueFields = {
  border_color?: string | null;
  finishes?: unknown;
  frame?: string | null;
  released_at?: string | null;
};

/**
 * Rarity colours on the set symbol started with Exodus (1998); the 1993 frame
 * and the first 1997-frame sets print every symbol black.
 */
const RARITY_COLOURS_FROM = "1998-06-15";

function hasRarityColour(card: ScanCard): boolean {
  const { frame, released_at } = card as ScanCard & CueFields;
  if (frame === "1993") return false;
  if (frame === "1997") return !released_at || released_at >= RARITY_COLOURS_FROM;
  return true;
}

type Face = { name?: string };

/** The printed name of one face, falling back to the card name. */
export function faceName(card: Pick<ScanCard, "name" | "card_faces">, face: number): string {
  const faces = card.card_faces as Face[] | null | undefined;
  return (Array.isArray(faces) ? faces[face]?.name : undefined) ?? card.name;
}

function faceCount(card: Pick<ScanCard, "card_faces">): number {
  const faces = card.card_faces as Face[] | null | undefined;
  return Array.isArray(faces) ? Math.max(1, faces.length) : 1;
}

/** Same card by name, ignoring case and punctuation. */
function sameName(a: ScanCard, b: ScanCard): boolean {
  return normalizeName(a.name) === normalizeName(b.name);
}

/**
 * How far the title OCR reads as this card's name. OCR often picks up a word
 * or two of noise past the name ("Goblin Riledriver hi OF"), so the read cut
 * to the name's own number of words counts too, a little less than a clean read.
 */
function ocrNameScore(ocrName: string, card: ScanCard, face: number): number {
  const name = faceName(card, face);
  const whole = Math.max(scoreCardName(ocrName, card.name), nameSimilarity(ocrName, name));
  const read = ocrName.trim().split(/\s+/);
  const length = name.trim().split(/\s+/).length;
  if (read.length <= length) return whole;
  const cut = nameSimilarity(read.slice(0, length).join(" "), name) * knobs.NAME_EXTRA_WORDS;
  return Math.max(whole, cut);
}

/** "0157" and "157" are the same collector number. */
function normalizeNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase().replace(/^0+(?=\d)/, "");
  return trimmed || null;
}

function sameCode(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

function isExactPrinting(card: ScanCard, collector: CollectorInfo | null): boolean {
  if (!collector?.setCode || !collector.collectorNumber) return false;
  return (
    sameCode(card.set, collector.setCode) &&
    normalizeNumber(card.collector_number) === normalizeNumber(collector.collectorNumber)
  );
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function evidence(signal: SignalName, agreement: number, quality: number, detail: string): SignalEvidence {
  return { signal, agreement: round(clamp(agreement, -1, 1)), quality: round(clamp(quality, 0, 1)), detail };
}

/** Agrees at good quality. */
export function signalAgrees(e: SignalEvidence): boolean {
  return e.agreement >= knobs.SIGNAL_AGREES && e.quality >= knobs.SIGNAL_QUALITY;
}

/** Contradicts at good quality. */
export function signalContradicts(e: SignalEvidence): boolean {
  return e.agreement <= knobs.SIGNAL_CONTRADICTS && e.quality >= knobs.SIGNAL_QUALITY;
}

/** Score change from a small cue (rarity, border, foil). */
function cueAdjustment(e: SignalEvidence, bonus: number, penalty: number): number {
  if (e.agreement > 0) return bonus * e.agreement * e.quality;
  if (e.agreement < 0 && e.quality >= knobs.SIGNAL_QUALITY) return -penalty * -e.agreement * e.quality;
  return 0;
}

export function imageAgreement(similarity: number): number {
  return clamp((similarity - knobs.IMAGE_ZERO) / (knobs.IMAGE_FULL - knobs.IMAGE_ZERO), 0, 1);
}

// ---- Rarity ----

const RARITY_LADDER: readonly string[] = ["common", "uncommon", "rare", "mythic"];
const LETTER_RARITY: Partial<Record<string, string>> = {
  C: "common",
  U: "uncommon",
  R: "rare",
  M: "mythic",
  S: "special",
};

function cardRarity(card: ScanCard): string | null {
  const rarity = card.rarity?.trim().toLowerCase();
  if (!rarity) return null;
  return rarity === "bonus" ? "special" : rarity;
}

function rarityEvidence(card: ScanCard, input: RecognitionInput): SignalEvidence[] {
  const actual = cardRarity(card);
  if (!actual) return [];
  const out: SignalEvidence[] = [];

  // The letter printed on the collector line (2015+). T and L (tokens, lands)
  // aren't rarities. An S is printed on some cards Scryfall files under
  // another rarity, so a mismatched S is no evidence either way.
  const letter = input.collector?.rarity ?? null;
  const fromLetter = letter ? LETTER_RARITY[letter] : undefined;
  if (letter && fromLetter && (letter !== "S" || actual === "special")) {
    const agrees = fromLetter === actual;
    out.push(
      evidence(
        "rarity",
        agrees ? 1 : -1,
        knobs.RARITY_LETTER_QUALITY,
        `letter ${letter} ${agrees ? "matches" : "but card is"} ${actual}`,
      ),
    );
  }

  // The set symbol's colour. It can't express special/bonus, so those cards
  // get no evidence from it.
  // Before Exodus every symbol was black, so its colour says nothing.
  const colour = hasRarityColour(card) ? input.rarityColour : null;
  if (colour && RARITY_LADDER.includes(actual)) {
    const steps = Math.abs(RARITY_LADDER.indexOf(colour.value) - RARITY_LADDER.indexOf(actual));
    const agreement = steps === 0 ? 1 : steps === 1 ? knobs.RARITY_NEAR_MISS : -1;
    out.push(
      evidence(
        "rarity",
        agreement,
        colour.quality,
        `symbol looks ${colour.value}${steps === 0 ? "" : `, card is ${actual}`}`,
      ),
    );
  }
  return out;
}

// ---- Set symbol ----

/**
 * The symbol's shape against this card's set. It agrees when the card's set
 * fits and fits clearly better than every other candidate set, and
 * contradicts when another set fits clearly better. With only one set to go
 * on, a fit agrees but a poor fit says nothing (the read may be off).
 */
export function symbolEvidence(card: ScanCard, input: RecognitionInput): SignalEvidence[] {
  const read = input.setSymbol;
  if (!read) return [];
  // The first core sets (1993 frame) print no symbol at all.
  if ((card as ScanCard & CueFields).frame === "1993") return [];
  const code = card.set?.trim().toLowerCase();
  const own = code ? read.scores[code] : undefined;
  if (own === undefined) return [];
  let rival: string | null = null;
  let rivalScore = -1;
  for (const [other, score] of Object.entries(read.scores)) {
    // A digital-only set is never on a card in front of a camera.
    if (isDigitalOnly({ set: other })) continue;
    if (other !== code && score > rivalScore) {
      rival = other;
      rivalScore = score;
    }
  }
  const fits = own >= knobs.SYMBOL_MATCH;
  let agreement: number;
  let detail: string;
  if (!rival) {
    agreement = fits ? 1 : 0;
    detail = `symbol ${percent(own)} like ${code!.toUpperCase()}`;
  } else {
    const lead = own - rivalScore;
    const margin = Math.max(knobs.SYMBOL_MARGIN, 1e-6);
    if (lead >= 0) agreement = fits ? clamp(lead / margin, 0, 1) : 0;
    else agreement = rivalScore >= knobs.SYMBOL_MATCH ? clamp(lead / margin, -1, 0) : 0;
    detail =
      lead >= 0
        ? `symbol ${percent(own)} like ${code!.toUpperCase()}, next ${rival.toUpperCase()} ${percent(rivalScore)}`
        : `symbol looks more like ${rival.toUpperCase()} (${percent(rivalScore)} vs ${percent(own)})`;
  }
  return [evidence("symbol", round(agreement), read.quality, detail)];
}

// ---- Border ----

/**
 * World Championship decks and the Pro Tour Collector Set are all
 * gold-bordered: known from the set alone when a row has no border_color yet.
 */
const GOLD_BORDER_SETS = /^(wc\d{2}|ptc)$/;

function borderEvidence(card: ScanCard, input: RecognitionInput): SignalEvidence[] {
  const stored = (card as ScanCard & CueFields).border_color?.trim().toLowerCase();
  const fromSet = !stored && GOLD_BORDER_SETS.test(card.set?.toLowerCase() ?? "");
  const actual = stored ? stored : fromSet ? "gold" : undefined;
  const read = input.border;
  if (!actual || !read) return [];
  const agrees = read.value === actual;
  return [
    evidence(
      "border",
      agrees ? 1 : -1,
      fromSet ? read.quality * 0.8 : read.quality,
      `looks ${read.value}${agrees ? "" : `, card is ${actual}`}`,
    ),
  ];
}

// ---- Foil ----

/** The printing's finishes ("nonfoil", "foil", "etched"), or null when unknown. */
export function cardFinishes(card: ScanCard): string[] | null {
  const raw = (card as ScanCard & CueFields).finishes;
  if (!Array.isArray(raw)) return null;
  const finishes = raw.filter((value): value is string => typeof value === "string" && value !== "");
  return finishes.length > 0 ? finishes : null;
}

/** The printing's finish that a foil mark points to, if it comes in one. */
function finishForMark(mark: FoilMark, finishes: string[]): string | null {
  if (mark === "nonfoil") return finishes.includes("nonfoil") ? "nonfoil" : null;
  // Etched foils print the star too.
  if (finishes.includes("foil")) return "foil";
  if (finishes.includes("etched")) return "etched";
  return null;
}

function foilEvidence(card: ScanCard, collector: CollectorInfo | null): SignalEvidence[] {
  const mark = collector?.foilMark ?? null;
  const finishes = cardFinishes(card);
  if (!mark || !finishes) return [];
  const glyph = mark === "foil" ? "star" : "dot";
  const finish = finishForMark(mark, finishes);
  return finish
    ? [evidence("foil", knobs.FOIL_ALLOWED_AGREEMENT, knobs.FOIL_MARK_QUALITY, `${glyph}, comes in ${finish}`)]
    : [evidence("foil", -1, knobs.FOIL_MARK_QUALITY, `${glyph}, but only ${finishes.join("/")}`)];
}

/**
 * Which finish to suggest adding this printing as:
 *  1. the only finish it came in, if just one;
 *  2. else what the foil mark says, if the printing comes in that;
 *  3. else non-foil (or its first finish, if it has no non-foil), as a guess.
 */
export function suggestFinish(card: ScanCard, collector: CollectorInfo | null): SuggestedFinish {
  const finishes = cardFinishes(card);
  if (finishes?.length === 1) {
    return { finish: finishes[0]!, confidence: FINISH_ONLY_OPTION_CONFIDENCE, reason: "only printing" };
  }
  const mark = collector?.foilMark ?? null;
  if (mark) {
    const glyph = mark === "foil" ? "star" : "dot";
    if (!finishes) {
      return {
        finish: mark,
        confidence: FINISH_MARK_UNCHECKED_CONFIDENCE,
        reason: `${glyph} by the set code, finishes unknown`,
      };
    }
    const finish = finishForMark(mark, finishes);
    if (finish) {
      return { finish, confidence: FINISH_FROM_MARK_CONFIDENCE, reason: `${glyph} by the set code` };
    }
  }
  const fallback = !finishes || finishes.includes("nonfoil") ? "nonfoil" : finishes[0]!;
  return { finish: fallback, confidence: FINISH_DEFAULT_CONFIDENCE, reason: "guess" };
}

// ---- Collector ----

function collectorEvidence(
  card: ScanCard,
  collector: CollectorInfo | null,
  setVerified: boolean,
): SignalEvidence[] {
  if (!collector?.setCode) {
    // An older card's "140/249": no set, but the number still tells reprints apart.
    const readNumber = normalizeNumber(collector?.collectorNumber);
    const total = collector?.total ? Number(collector.total) : NaN;
    // "205/350": a number past the total is a misread.
    const fitsTotal = !Number.isFinite(total) || !/^\d+$/.test(readNumber ?? "") || Number(readNumber) <= total;
    if (readNumber && fitsTotal && readNumber === normalizeNumber(card.collector_number)) {
      return [evidence("collector", knobs.NUMBER_ONLY_AGREEMENT, knobs.NUMBER_ONLY_QUALITY, `#${readNumber} matches`)];
    }
    return [];
  }
  const setCode = collector.setCode.toLowerCase();
  const hasNumber = !!collector.collectorNumber;
  const read = hasNumber ? `${setCode} #${normalizeNumber(collector.collectorNumber)}` : setCode;
  const lang = collector.lang && sameCode(card.lang, collector.lang) ? `, ${collector.lang}` : "";

  if (isExactPrinting(card, collector)) {
    return [evidence("collector", 1, knobs.COLLECTOR_QUALITY_FULL, `${read} matches${lang}`)];
  }
  if (sameCode(card.set, setCode)) {
    // OCR drops thin edge digits ("87" off "187") but doesn't add any, so a
    // number that's a piece of this card's says no more or less than no number.
    const readNumber = normalizeNumber(collector.collectorNumber);
    const cardNumber = normalizeNumber(card.collector_number);
    if (readNumber && cardNumber && cardNumber.includes(readNumber)) {
      return [
        evidence(
          "collector",
          knobs.COLLECTOR_SET_AGREEMENT,
          knobs.COLLECTOR_QUALITY_SET,
          `${read}: set matches, number partly read (${cardNumber})${lang}`,
        ),
      ];
    }
    return hasNumber
      ? [
          evidence(
            "collector",
            knobs.COLLECTOR_NUMBER_MISMATCH_AGREEMENT,
            knobs.COLLECTOR_QUALITY_FULL,
            `${read}: set matches, number doesn't${lang}`,
          ),
        ]
      : [evidence("collector", knobs.COLLECTOR_SET_AGREEMENT, knobs.COLLECTOR_QUALITY_SET, `set ${read} matches${lang}`)];
  }
  // A set code nothing else confirms is more likely a misread than a
  // printing we've never heard of, so it barely counts against this card.
  const quality = !setVerified
    ? knobs.COLLECTOR_QUALITY_UNVERIFIED
    : hasNumber
      ? knobs.COLLECTOR_QUALITY_FULL
      : knobs.COLLECTOR_QUALITY_SET;
  return [evidence("collector", knobs.COLLECTOR_CONTRADICTION, quality, `read ${read}, card is ${card.set}`)];
}

// ---- Copyright year ----

/**
 * The number read on an older card (no set code) is this printing's, the
 * copyright year fits it and the name read is this card's. A number bigger
 * than the set total read with it ("350/205") is a misread, so it doesn't count.
 */
function oldPrintingRead(
  card: ScanCard,
  nameScore: number,
  collectorSignals: SignalEvidence[],
  yearSignals: SignalEvidence[],
  nameBar: number = knobs.NAME_AGREES,
): boolean {
  return (
    nameScore >= nameBar &&
    collectorSignals.some(signalAgrees) &&
    yearSignals.some(signalAgrees)
  );
}

function releaseYear(card: ScanCard): number | null {
  const released = (card as CueFields).released_at;
  const year = released ? Number(released.slice(0, 4)) : NaN;
  return Number.isFinite(year) ? year : null;
}

function yearEvidence(card: ScanCard, printedYear: number | null | undefined): SignalEvidence[] {
  if (!printedYear) return [];
  const released = releaseYear(card);
  if (released === null) return [];
  // Sets print the year before they come out, so © 2011 fits a 2011 or 2012 release.
  if (released === printedYear || released === printedYear + 1) {
    return [evidence("year", knobs.YEAR_AGREEMENT, knobs.YEAR_QUALITY, `© ${printedYear}, released ${released}`)];
  }
  return [
    evidence("year", knobs.YEAR_MISMATCH_AGREEMENT, knobs.YEAR_MISMATCH_QUALITY, `© ${printedYear}, but released ${released}`),
  ];
}

// ---- Type line wording ----

function typeEvidence(card: ScanCard, face: number, input: RecognitionInput): SignalEvidence[] {
  const cue = typeLineCue(card as ScanCard & CueFields & { type_line?: string | null }, face, input.typeLine ?? null);
  return cue ? [evidence("type", cue.agreement, knobs.TYPE_QUALITY, cue.detail)] : [];
}

// ---- Frame era ----

const ERA_LABEL = { old: "old frame", "2003": "2003 frame", "2015": "2015 frame", future: "future frame" } as const;

function frameEvidence(card: ScanCard, input: RecognitionInput): SignalEvidence[] {
  const read = readFrameEra({ setCode: input.collector?.setCode ?? null, printedYear: input.printedYear ?? null });
  if (!read) return [];
  const own = cardFrameEra(card as ScanCard & CueFields);
  if (!own || own.era === "future") return [];
  const quality = own.inferred ? knobs.FRAME_INFERRED_QUALITY : knobs.FRAME_QUALITY;
  const agrees = own.era === read;
  const guess = own.inferred ? " (from its date)" : "";
  return [
    evidence(
      "frame",
      agrees ? 1 : -1,
      quality,
      agrees ? `${ERA_LABEL[read]}${guess}` : `reads ${ERA_LABEL[read]}, card is ${ERA_LABEL[own.era]}${guess}`,
    ),
  ];
}

export function rankRecognition(input: RecognitionInput): RecognitionResult {
  const { collector } = input;
  const ocrName = input.ocrName?.trim() ? input.ocrName.trim() : null;

  // One entry per printing; a DFC can match on both faces, keep the better.
  type Entry = { card: ScanCard; face: number; similarity: number | null; foundBy: "image" | "printing" | "name" };
  const byId = new Map<string, Entry>();
  // The camera sees paper: Magic Online and Arena printings never count.
  const paper = (card: ScanCard) => !isDigitalOnly(card);
  input = {
    ...input,
    matches: input.matches.filter((m) => paper(m.card)),
    printing: input.printing && paper(input.printing) ? input.printing : null,
    named: input.named?.filter(paper),
  };
  const printing = input.printing;
  for (const match of input.matches) {
    const existing = byId.get(match.card.id);
    if (!existing || (existing.similarity ?? -1) < match.similarity) {
      byId.set(match.card.id, { card: match.card, face: match.face, similarity: match.similarity, foundBy: "image" });
    }
  }

  const topMatch = [...input.matches].sort((a, b) => b.similarity - a.similarity)[0] ?? null;

  // The server's printing lookup (set + number from OCR) only joins when it
  // agrees with something else, so a misread number can't add a random card.
  if (printing && !byId.has(printing.id)) {
    const agreesWithImage = topMatch !== null && sameName(topMatch.card, printing);
    // Check every face, and remember which one the OCR'd name is.
    let nameFace: number | null = null;
    if (ocrName !== null) {
      let bestFaceScore = -1;
      for (let face = 0; face < faceCount(printing); face++) {
        if (ocrNameScore(ocrName, printing, face) < knobs.NAME_AGREES) continue;
        const own = nameSimilarity(ocrName, faceName(printing, face));
        if (own > bestFaceScore) {
          bestFaceScore = own;
          nameFace = face;
        }
      }
    }
    if (agreesWithImage || nameFace !== null) {
      const imageFace = agreesWithImage && topMatch.face < faceCount(printing) ? topMatch.face : 0;
      byId.set(printing.id, { card: printing, face: nameFace ?? imageFace, similarity: null, foundBy: "printing" });
    }
  }

  // Printings found by the name read only join when the name really is theirs
  // (the server's lookup is fuzzy). This is how cards with no set code on the
  // collector line, most from before 2015, are found without card pictures.
  // When the set and number already named a printing that the name agrees
  // with, the other printings stay out: they'd only crowd the lead of the
  // one the card itself says it is.
  const printingJoined = printing !== null && byId.get(printing.id)?.foundBy === "printing";
  // Name first: the server already picked the one closest name of every
  // card, so a rough read of it is enough to bring its printings in, as long
  // as no other card's name came nearly as close.
  const nameFirst = input.nameFirst === true;
  const pick = input.namedMatch ?? null;
  const namePickClear = pick?.next == null || pick.similarity - pick.next >= knobs.NAME_PICK_LEAD;
  // An older card's number, year and name pick its printing (rule e); name
  // first lets a rough name do it, since the number and year say the rest.
  const oldNameBar = nameFirst ? Math.min(knobs.NAME_CARD_SURE, knobs.NAME_AGREES) : knobs.NAME_AGREES;
  const namedJoin = nameFirst && namePickClear ? Math.min(knobs.NAME_FIND, knobs.NAME_AGREES) : knobs.NAME_AGREES;
  if (ocrName !== null && !printingJoined) {
    for (const card of input.named ?? []) {
      if (byId.has(card.id)) continue;
      let bestFace: number | null = null;
      let bestScore = -1;
      for (let face = 0; face < faceCount(card); face++) {
        const score = ocrNameScore(ocrName, card, face);
        if (score >= namedJoin && score > bestScore) {
          bestScore = score;
          bestFace = face;
        }
      }
      if (bestFace !== null) byId.set(card.id, { card, face: bestFace, similarity: null, foundBy: "name" });
    }
  }

  const entries = [...byId.values()];
  const nameScores = new Map<string, number>();
  if (ocrName) {
    for (const { card, face } of entries) nameScores.set(card.id, ocrNameScore(ocrName, card, face));
  }

  // A set code is real if the lookup resolved it or some candidate is in it.
  const setVerified =
    !!collector?.setCode &&
    ((printing !== null && sameCode(printing.set, collector.setCode)) ||
      entries.some(({ card }) => sameCode(card.set, collector.setCode)));

  const nameQuality = clamp(input.ocrNameConfidence ?? knobs.NAME_DEFAULT_QUALITY, 0, 1);
  const nameWeight = Math.min(1, nameQuality / knobs.NAME_DEFAULT_QUALITY);
  const ramp = (score: number) => clamp((score - knobs.NAME_FLOOR) / (1 - knobs.NAME_FLOOR), 0, 1);

  const candidates: RecognitionCandidate[] = [];
  const order = new Map(entries.map((entry, index) => [entry.card.id, index]));
  for (const { card, face, similarity, foundBy } of entries) {
    const reasons: string[] = [];
    const signals: SignalEvidence[] = [];

    let base: number;
    if (similarity !== null) {
      base = similarity;
      reasons.push(`image ${percent(similarity)}`);
      signals.push(evidence("image", imageAgreement(similarity), 1, `image ${percent(similarity)}`));
    } else {
      // A reprint the image search didn't return looks like the ones it did.
      const sibling = input.matches
        .filter((match) => sameName(match.card, card))
        .reduce<number | null>((best, match) => Math.max(best ?? -1, match.similarity), null);
      base = sibling ?? (foundBy === "name" ? knobs.NAMED_ONLY_SIMILARITY : knobs.PRINTING_ONLY_SIMILARITY);
      reasons.push(foundBy === "name" ? "found by name" : "found by set and number");
      signals.push(
        sibling === null
          ? evidence("image", 0, 0, "not in the image matches")
          : evidence(
              "image",
              imageAgreement(sibling),
              knobs.IMAGE_BORROWED_QUALITY,
              `same art as another printing, ${percent(sibling)}`,
            ),
      );
    }

    let nameScore: number | null = null;
    let nameBonus = 0;
    if (ocrName) {
      nameScore = nameScores.get(card.id) ?? 0;
      const agreement = ramp(nameScore);
      nameBonus = knobs.NAME_WEIGHT * agreement * nameWeight;
      if (nameScore >= knobs.NAME_AGREES) reasons.push(`name read ${percent(nameScore)}`);

      // The OCR clearly read some other candidate's name, and not this one's.
      const other = entries
        .filter((entry) => entry.card.id !== card.id && !sameName(entry.card, card))
        .reduce((best, entry) => Math.max(best, nameScores.get(entry.card.id) ?? 0), 0);
      if (nameScore < knobs.NAME_AGREES && other >= knobs.NAME_AGREES) {
        signals.push(evidence("name", -ramp(other), nameQuality, `"${ocrName}" is another card's name`));
      } else {
        signals.push(evidence("name", agreement, nameQuality, `"${ocrName}" ${percent(nameScore)}`));
      }
    }

    let printingBonus = 0;
    if (isExactPrinting(card, collector)) {
      printingBonus = knobs.EXACT_PRINTING_BONUS;
      reasons.push("set and number match");
    } else if (collector?.setCode && sameCode(card.set, collector.setCode)) {
      printingBonus = knobs.SET_BONUS;
      reasons.push("set matches");
    }
    if (collector?.lang && sameCode(card.lang, collector.lang)) {
      printingBonus += knobs.LANG_BONUS;
    }
    const collectorSignals = collectorEvidence(card, collector, setVerified);
    if (!collector?.setCode && collectorSignals.some(signalAgrees)) {
      printingBonus += knobs.NUMBER_ONLY_BONUS;
      reasons.push("number matches");
    }
    signals.push(...collectorSignals);

    const yearSignals = yearEvidence(card, input.printedYear);
    for (const e of yearSignals) {
      printingBonus += signalAgrees(e) ? knobs.YEAR_BONUS : -knobs.YEAR_PENALTY;
      reasons.push(signalAgrees(e) ? "year matches" : "year doesn't match");
      signals.push(e);
    }
    // An older card's number, its year and its name, all this printing's:
    // that's the printing, as surely as set and number on a newer card.
    if (!collector?.setCode && oldPrintingRead(card, nameScores.get(card.id) ?? 0, collectorSignals, yearSignals, oldNameBar)) {
      printingBonus += knobs.OLD_PRINTING_BONUS;
      reasons.push("number, year and name match");
    }

    let cueBonus = 0;
    const cues: [SignalEvidence[], number, number][] = [
      [typeEvidence(card, face, input), knobs.TYPE_BONUS, knobs.TYPE_PENALTY],
      [frameEvidence(card, input), knobs.FRAME_BONUS, knobs.FRAME_PENALTY],
      [symbolEvidence(card, input), knobs.SYMBOL_BONUS, knobs.SYMBOL_PENALTY],
      [rarityEvidence(card, input), knobs.RARITY_BONUS, knobs.RARITY_PENALTY],
      [borderEvidence(card, input), knobs.BORDER_BONUS, knobs.BORDER_PENALTY],
      [foilEvidence(card, collector), knobs.FOIL_BONUS, knobs.FOIL_PENALTY],
    ];
    for (const [found, bonus, penalty] of cues) {
      for (const e of found) {
        cueBonus += cueAdjustment(e, bonus, penalty);
        signals.push(e);
        if (signalAgrees(e)) reasons.push(`${e.signal} matches`);
        else if (signalContradicts(e)) reasons.push(`${e.signal} doesn't match`);
      }
    }

    if (face > 0) reasons.push("back face");

    candidates.push({
      card,
      face,
      similarity,
      nameScore: nameScore === null ? null : round(nameScore),
      score: round(base + nameBonus + printingBonus + cueBonus),
      reasons,
      signals,
      suggestedFinish: suggestFinish(card, collector),
    });
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      (b.similarity ?? -1) - (a.similarity ?? -1) ||
      a.card.name.localeCompare(b.card.name) ||
      // Same score, same card: the server's likeliest printing first (the
      // set read, then the language, then newest).
      (order.get(a.card.id) ?? 0) - (order.get(b.card.id) ?? 0),
  );

  const top = candidates[0];
  const runnerUp = candidates[1];
  let confident = false;
  let cardSure: RecognitionResult["cardSure"];
  if (top) {
    const contradicted = top.signals.some(signalContradicts);

    const margin = runnerUp ? top.score - runnerUp.score : Infinity;
    const agreeing = new Set(
      top.signals.filter((e) => COUNTED_SIGNALS.includes(e.signal) && signalAgrees(e)).map((e) => e.signal),
    );
    const signalsSure = margin >= knobs.CONFIDENT_MARGIN && agreeing.size >= knobs.CONFIDENT_SIGNALS;

    const nameAgrees =
      (top.nameScore ?? 0) >= knobs.NAME_AGREES || (topMatch !== null && sameName(topMatch.card, top.card));
    const printingSure = isExactPrinting(top.card, collector) && nameAgrees;

    const imageAloneSure =
      margin >= knobs.IMAGE_ALONE_MARGIN &&
      (top.similarity ?? 0) >= knobs.IMAGE_ALONE_SIMILARITY &&
      !candidates.slice(1).some((other) => sameName(other.card, top.card));

    // d: a near-perfect name read of a card with only one printing, when
    // there are no pictures to compare at all (none indexed yet). With
    // pictures, the image has to have its say (a, c).
    const nameAloneSure =
      input.matches.length === 0 &&
      (top.nameScore ?? 0) >= knobs.NAME_ALONE_SCORE &&
      top.signals.some((e) => e.signal === "name" && e.quality >= knobs.SIGNAL_QUALITY) &&
      // Anything else read off the card (set, number, year) has to fit too.
      !top.signals.some((e) => (e.signal === "collector" || e.signal === "year") && !signalAgrees(e)) &&
      !candidates.slice(1).some((other) => sameName(other.card, top.card) || (other.nameScore ?? 0) >= knobs.NAME_AGREES);

    // e: an older card's number, year and name all name this printing, and
    // no other printing of the name has that number.
    const topNumber = normalizeNumber(top.card.collector_number);
    const oldPrintingSure =
      top.reasons.includes("number, year and name match") &&
      !candidates.slice(1).some(
        (other) => sameName(other.card, top.card) && normalizeNumber(other.card.collector_number) === topNumber,
      );

    // f: name first. With no pictures, a good-enough name read that no other
    // card's name competes with is sure of the card. It's added on its own
    // when something read off the card picks the printing: set and number,
    // a set code only one of its printings has, an older card's number and
    // year, or it only ever had one printing. Otherwise only the printing
    // is asked.
    let nameFirstSure = false;
    if (nameFirst && input.matches.length === 0 && namePickClear && !contradicted) {
      const topName = top.nameScore ?? 0;
      const others = candidates.slice(1);
      const sameCard = (other: RecognitionCandidate) => sameName(other.card, top.card);
      const knowsCard =
        topName >= knobs.NAME_CARD_SURE &&
        top.signals.some((e) => e.signal === "name" && e.quality >= knobs.SIGNAL_QUALITY) &&
        !others.some((other) => !sameCard(other) && (other.nameScore ?? 0) >= knobs.NAME_FIND);
      if (knowsCard) {
        const printings = [top, ...others.filter(sameCard)];
        const readSet = collector?.setCode?.trim().toLowerCase() ?? null;
        const inReadSet = readSet ? printings.filter((c) => sameCode(c.card.set, readSet)) : [];
        const topNumber = normalizeNumber(top.card.collector_number);
        const onlyPrinting = printings.length === 1;
        const exact = isExactPrinting(top.card, collector);
        const onlyInSet = inReadSet.length === 1 && inReadSet[0] === top;
        const oldCard =
          top.reasons.includes("number, year and name match") &&
          !printings.slice(1).some((other) => normalizeNumber(other.card.collector_number) === topNumber);
        // Anything else read (set, number, year) has to fit this printing.
        const nothingOff = !top.signals.some(
          (e) => (e.signal === "collector" || e.signal === "year") && !signalAgrees(e) && e.quality >= knobs.SIGNAL_QUALITY,
        );
        nameFirstSure = nothingOff && (onlyPrinting || exact || onlyInSet || oldCard);
        if (!nameFirstSure) cardSure = { name: top.card.name };
      }
    }

    confident =
      !contradicted &&
      (signalsSure || printingSure || imageAloneSure || nameAloneSure || oldPrintingSure || nameFirstSure);
    if (confident) cardSure = undefined;
  }

  const colours =
    (input.rarityColour ?? input.border)
      ? { colours: { rarityColour: input.rarityColour ?? null, border: input.border ?? null } }
      : {};
  return { candidates: candidates.slice(0, MAX_CANDIDATES), confident, ...(cardSure ? { cardSure } : {}), ...colours };
}
