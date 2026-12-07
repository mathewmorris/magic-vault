/**
 * The scanner's scoring knobs, all in one place.
 *
 * docs/scanner-scoring.md explains how they combine. In short: every card the
 * scanner could be (a "candidate") gets a score, each thing read off the card
 * (a "cue") adds to it or takes from it, and the scanner only adds a card on
 * its own when the top candidate clears the confidence rules at the bottom of
 * this file. When it isn't sure it shows a short list to pick from instead.
 *
 * Turn one knob at a time and rescan the same cards. The tests in fuse.test.ts
 * and orientation.test.ts pin who wins in the cases that matter; if a change
 * breaks one, that's the behaviour it changed.
 */

/** The cues. Each candidate gets one reading per cue that was read. */
export type SignalName =
  | "image"
  | "name"
  | "collector"
  | "year"
  | "symbol"
  | "rarity"
  | "border"
  | "foil"
  | "type"
  | "frame";

// ===== Image (what the card looks like, needs card pictures indexed) =====

/** Image similarity that's no evidence at all; agreement ramps from here... */
export const IMAGE_ZERO = 0.3;
/** ...to 1 here (CONFIDENT_SIMILARITY, below, is halfway). */
export const CONFIDENT_SIMILARITY = 0.55;
export const IMAGE_FULL = 2 * CONFIDENT_SIMILARITY - IMAGE_ZERO;
/** How much to trust an image score borrowed from a reprint with the same art. */
export const IMAGE_BORROWED_QUALITY = 0.8;
/**
 * Starting score for a printing found only by set and number (the image
 * search didn't return it or a reprint of it).
 */
export const PRINTING_ONLY_SIMILARITY = 0.4;
/**
 * Starting score for a printing found only by the name read (no picture to
 * compare, e.g. before card pictures are indexed). Lower than the set and
 * number one: a name alone doesn't say which printing.
 */
export const NAMED_ONLY_SIMILARITY = 0.35;

// ===== Name (the title bar) =====

/** Most points a perfect name read adds. */
export const NAME_WEIGHT = 0.15;
/** Name similarity at or below this adds nothing (half-right reads don't help). */
export const NAME_FLOOR = 0.6;
/** Name similarity that counts as "read this card's name". */
export const NAME_AGREES = 0.8;
/**
 * A title read with extra words past the name ("Goblin Riledriver hi OF"):
 * the read cut to the name's length counts at this fraction of a clean read.
 */
export const NAME_EXTRA_WORDS = 0.95;
/** How much to trust the name read when Tesseract doesn't say. */
export const NAME_DEFAULT_QUALITY = 0.8;

// ===== Collector line (set code and number, bottom left from 2015) =====

/** Points when the set AND number read are this printing's. */
export const EXACT_PRINTING_BONUS = 0.25;
/** Points when only the set matches. */
export const SET_BONUS = 0.05;
/** Points when the language code matches. */
export const LANG_BONUS = 0.02;
/** How much to trust a set and number that both resolved... */
export const COLLECTOR_QUALITY_FULL = 0.9;
/** ...a set code alone... */
export const COLLECTOR_QUALITY_SET = 0.7;
/** ...or a set code nothing else confirms is real (likely a misread). */
export const COLLECTOR_QUALITY_UNVERIFIED = 0.3;
/** Agreement when only the set matches (no number read). */
export const COLLECTOR_SET_AGREEMENT = 0.6;
/** Agreement when the set matches but the number read is another card's. */
export const COLLECTOR_NUMBER_MISMATCH_AGREEMENT = 0.2;
/** Agreement when the set read isn't this printing's. */
export const COLLECTOR_CONTRADICTION = -0.6;

/**
 * A number read with no set code ("140/249" on an older card): points,
 * agreement and trust when it's this printing's number. Several printings of
 * a name rarely share one, so it's enough to pick one with the name.
 */
export const NUMBER_ONLY_BONUS = 0.08;
export const NUMBER_ONLY_AGREEMENT = 0.6;
export const NUMBER_ONLY_QUALITY = 0.7;

// ===== Copyright year (bottom line of an older card) =====

/**
 * The last year printed in the copyright ("1993-2011" -> 2011) against the
 * printing's release year. It agrees when the printing came out that year or
 * the next (sets print the year before they release). Points, agreement and
 * trust when it agrees...
 */
export const YEAR_BONUS = 0.08;
export const YEAR_AGREEMENT = 0.7;
export const YEAR_QUALITY = 0.7;
/**
 * ...and when it doesn't. Trusted less than SIGNAL_QUALITY on purpose: a
 * misread digit is common, so a wrong year costs a little but never vetoes.
 */
export const YEAR_PENALTY = 0.04;
export const YEAR_MISMATCH_AGREEMENT = -0.5;
export const YEAR_MISMATCH_QUALITY = 0.5;

/**
 * An older card whose number ("205/350") is this printing's, whose
 * copyright year fits it and whose name is read: that's the printing, as
 * surely as a set code and number on a newer card. Extra points on top of
 * the number and year ones, and enough on its own to add the card (when no
 * other printing of the name shares the number).
 */
export const OLD_PRINTING_BONUS = 0.15;

// ===== Type line wording (printed types against today's) =====
//
// A printed "Creature — Goblin" on a card that's "Goblin Warrior" today was
// printed before the 2007 type update; "Summon" before 1999. See
// printingCues.ts. Era evidence only: it never picks one printing alone.

export const TYPE_BONUS = 0.1;
export const TYPE_PENALTY = 0.12;
export const TYPE_QUALITY = 0.75;

// ===== Frame era (old, 2003, 2015 frame) =====
//
// What OCR read says about the frame (a set code on the collector line is
// the 2015 frame, the copyright year otherwise) against the printing's frame.
// Rows synced before the frame column guess it from the release date, and
// are trusted less.

export const FRAME_BONUS = 0.05;
export const FRAME_PENALTY = 0.08;
export const FRAME_QUALITY = 0.8;
export const FRAME_INFERRED_QUALITY = 0.6;

// ===== Set symbol (its shape says which set; its colour is the rarity) =====
//
// The symbol read off the card is compared with each candidate set's symbol
// (overlap over union, 0..1; see setSymbol.ts). It moves the score more than
// the small cues below, because a set is most of what tells reprints apart,
// and a clear mismatch blocks the scanner from adding the card on its own.
// It isn't one of COUNTED_SIGNALS yet: these defaults haven't been tried on
// enough real photos to let it vouch for a card.

/** A set's symbol fits at or above this overlap... */
export const SYMBOL_MATCH = 0.6;
/** ...and is told apart from another candidate set's by at least this much. */
export const SYMBOL_MARGIN = 0.1;
export const SYMBOL_BONUS = 0.06;
export const SYMBOL_PENALTY = 0.08;
/**
 * A read that fills most of its box (a glare or a blurry photo running the
 * symbol's notches and gaps together) carries little shape, and anything
 * round or square fits it. Trust falls from full at this fill...
 */
export const SYMBOL_BLOCKY_FILL = 0.84;
/** ...to none at this one. */
export const SYMBOL_SOLID_FILL = 0.96;

// ===== Small cues: they narrow reprints down, never decide alone =====

export const RARITY_BONUS = 0.03;
export const RARITY_PENALTY = 0.04;
/** How much to trust the rarity letter on the collector line. */
export const RARITY_LETTER_QUALITY = 0.7;
/** Set symbol colour one step off (common/uncommon, rare/mythic): easy to confuse. */
export const RARITY_NEAR_MISS = -0.4;

export const BORDER_BONUS = 0.02;
export const BORDER_PENALTY = 0.03;

export const FOIL_BONUS = 0.01;
export const FOIL_PENALTY = 0.03;
/** How much to trust a star or dot the collector parser was willing to call. */
export const FOIL_MARK_QUALITY = 0.7;
/** Agreement when the printing comes in the finish the mark says (most do). */
export const FOIL_ALLOWED_AGREEMENT = 0.3;

// ===== When a cue counts =====

/** A cue agrees with a candidate at or above this agreement... */
export const SIGNAL_AGREES = 0.5;
/** ...and contradicts it at or below this one. */
export const SIGNAL_CONTRADICTS = -0.5;
/** A cue read at least this well counts: it can agree, veto, or cost points. */
export const SIGNAL_QUALITY = 0.6;

// ===== Confidence: when the scanner adds a card on its own =====
//
// Never when any well-read cue contradicts the top card. Otherwise any of:
//  a. it leads the next card by CONFIDENT_MARGIN and CONFIDENT_SIGNALS of the
//     COUNTED_SIGNALS agree with it;
//  b. the set and number name this exact printing and the name agrees;
//  c. the image alone is very sure and no reprint competes;
//  d. no card pictures to compare at all, the name read is near perfect,
//     only one printing has that name, and any set, number or year read fits;
//  f. (name first) no card pictures, the name read is sure of the card, and
//     the set code, number or year pick one printing (or it only has one).

/** a: the lead over the next card... */
export const CONFIDENT_MARGIN = 0.06;
/** ...and how many independent cues must agree. */
export const COUNTED_SIGNALS: readonly SignalName[] = ["image", "name", "collector", "year"];
export const CONFIDENT_SIGNALS = 2;
/** c: the image alone is enough at this similarity... */
export const IMAGE_ALONE_SIMILARITY = 0.8;
/** ...with this lead. */
export const IMAGE_ALONE_MARGIN = 2 * CONFIDENT_MARGIN;
/** d: how close the name read must be. */
export const NAME_ALONE_SCORE = 0.95;

// ===== Name first (the scanNameFirst flag; off, none of these apply) =====
//
// With no card pictures to compare, the name is what finds the card. OCR
// rarely reads a title perfectly (fonts change across the eras), so a rough
// read finds the card, and the set code, number, year and symbol pick the
// printing. When nothing picks one, the scanner asks only which printing.

/** A name read this close finds the card's printings (NAME_AGREES without the flag)... */
export const NAME_FIND = 0.6;
/** ...and is sure of the card at this, when no other card's name is near. */
export const NAME_CARD_SURE = 0.72;
/**
 * How far the next closest card name (the server's trigram pick) must trail
 * the one read, for the read to count as that card and not another.
 */
export const NAME_PICK_LEAD = 0.1;

// ===== Deck run: a good guess, or no idea =====
//
// Only in a deck run, and only after MAX_SCAN_ATTEMPTS looks (scanLoop.ts)
// didn't get to sure. The best of those looks is judged again against two
// looser bars (runVerdict in scanLoop.ts), so a run of 100 cards doesn't pile
// up every card that was nearly sure:
//  - a good guess goes in anyway, marked as a guess with a one-tap fix. It
//    needs a score of GUESS_MIN_SCORE, a lead of GUESS_MARGIN over the next
//    card and GUESS_SIGNALS of the COUNTED_SIGNALS agreeing. Never when a
//    well-read cue contradicts it, same as sure.
//  - under NO_IDEA_SCORE the scanner has no idea what the card is: it goes in
//    the check later pile marked "no idea", its picks shown as long shots.
//  - anything between goes in the check later pile as now.

/**
 * Score a guess needs. Under the sure bar (CONFIDENT_SIMILARITY plus what
 * the cues add, usually 0.65+), over an image match that's barely evidence
 * plus a half-right name.
 */
export const GUESS_MIN_SCORE = 0.5;
/** A guess's lead over the next card: half of CONFIDENT_MARGIN. */
export const GUESS_MARGIN = 0.03;
/** How many of the COUNTED_SIGNALS must agree with a guess (sure needs CONFIDENT_SIGNALS). */
export const GUESS_SIGNALS = 1;
/**
 * Under this the best look is no idea. About a picture-only start score
 * (PRINTING_ONLY_SIMILARITY) or an image similarity barely over IMAGE_ZERO
 * with nothing else agreeing.
 */
export const NO_IDEA_SCORE = 0.4;

// ===== Sharp enough to read =====

/**
 * Never add a card on its own while its text is blurrier than this
 * (textSharpness in focus.ts: the Laplacian variance of the blurrier text
 * band on the card at its own size in the frame). A still card off a good
 * phone is 1,000+; a webcam picture that looks sharp to a person scores
 * 300 to 500 (Mat's Goblin Piledriver frame scores about 460 through the
 * browser check's video). Under about 150 the type line and rules text
 * start to smear (that frame blurred by 1.2 px scores 110). Below it the
 * scanner refocuses and looks again; snap mode snaps anyway after a couple
 * of looks but waits for a tap. A knob in the tuning panel.
 */
export const TEXT_SHARPNESS_MIN = 150;

// ===== Finding the card =====

/**
 * The outline must be this sure before the scanner locks on it: the corner
 * model's own score, or for OpenCV's edge search a score from how
 * card-shaped the outline is (contourPick.ts).
 */
export const DETECT_MIN_SCORE = 0.5;
/**
 * Every corner of the outline within this many degrees of square... (65
 * allows 65 to 115; a card tilted toward the camera stays near 80 to 100).
 */
export const CARD_MIN_CORNER_ANGLE = 65;
/** ...and each side at least this fraction of the side across from it. */
export const CARD_MIN_SIDE_BALANCE = 0.7;
/**
 * How much detail (average brightness change between neighbouring pixels,
 * 0 to 255) the inside of an outline needs to count as a card. Mat's blank
 * sheet of paper measured about 2; every card face measured 22 to 28.
 * See cardContent.ts.
 */
export const CARD_MIN_DETAIL = 8;
/**
 * A card-shaped rectangle (square corners, 63 x 88) replaces the outline as
 * found unless the outline as found sits on the card's edges clearly better:
 * the rectangle needs at least this fraction of its edge score. See
 * squareCard.ts.
 */
export const SQUARE_CARD_PREFERENCE = 0.9;

/** How many candidates to keep for the pick list. */
export const MAX_CANDIDATES = 10;

// ===== Suggested finish (foil or not) =====

/** The printing only comes in one finish. */
export const FINISH_ONLY_OPTION_CONFIDENCE = 1;
/** The foil mark read, and the printing comes in that finish. */
export const FINISH_FROM_MARK_CONFIDENCE = 0.7;
/** The foil mark read, but we don't know the printing's finishes. */
export const FINISH_MARK_UNCHECKED_CONFIDENCE = 0.5;
/** Nothing to go on: a guess. */
export const FINISH_DEFAULT_CONFIDENCE = 0.2;
/**
 * A scanned card goes in nonfoil unless the suggested finish is another one
 * and it's more sure than this (house rule from issue 119: "over 85%").
 * Today only a printing that comes in one finish clears it; the foil mark
 * alone (FINISH_FROM_MARK_CONFIDENCE) doesn't. There's a foil toggle on each
 * card in the review list either way.
 */
export const FOIL_SUGGEST_MIN_CONFIDENCE = 0.85;

// ===== Changing knobs for one session (the tuning panel on /scan) =====

/**
 * The knobs the tuning panel can change, at their defaults above. The two
 * that follow from others (IMAGE_FULL, IMAGE_ALONE_MARGIN) are worked out
 * again whenever these change.
 */
export const DEFAULT_KNOBS = {
  DETECT_MIN_SCORE,
  CARD_MIN_CORNER_ANGLE,
  CARD_MIN_SIDE_BALANCE,
  CARD_MIN_DETAIL,
  SQUARE_CARD_PREFERENCE,
  TEXT_SHARPNESS_MIN,
  IMAGE_ZERO,
  CONFIDENT_SIMILARITY,
  IMAGE_BORROWED_QUALITY,
  PRINTING_ONLY_SIMILARITY,
  NAMED_ONLY_SIMILARITY,
  NAME_WEIGHT,
  NAME_FLOOR,
  NAME_AGREES,
  NAME_EXTRA_WORDS,
  NAME_DEFAULT_QUALITY,
  EXACT_PRINTING_BONUS,
  SET_BONUS,
  LANG_BONUS,
  COLLECTOR_QUALITY_FULL,
  COLLECTOR_QUALITY_SET,
  COLLECTOR_QUALITY_UNVERIFIED,
  COLLECTOR_SET_AGREEMENT,
  COLLECTOR_NUMBER_MISMATCH_AGREEMENT,
  COLLECTOR_CONTRADICTION,
  NUMBER_ONLY_BONUS,
  NUMBER_ONLY_AGREEMENT,
  NUMBER_ONLY_QUALITY,
  YEAR_BONUS,
  YEAR_AGREEMENT,
  YEAR_QUALITY,
  YEAR_PENALTY,
  YEAR_MISMATCH_AGREEMENT,
  YEAR_MISMATCH_QUALITY,
  OLD_PRINTING_BONUS,
  TYPE_BONUS,
  TYPE_PENALTY,
  TYPE_QUALITY,
  FRAME_BONUS,
  FRAME_PENALTY,
  FRAME_QUALITY,
  FRAME_INFERRED_QUALITY,
  SYMBOL_MATCH,
  SYMBOL_MARGIN,
  SYMBOL_BONUS,
  SYMBOL_PENALTY,
  SYMBOL_BLOCKY_FILL,
  SYMBOL_SOLID_FILL,
  RARITY_BONUS,
  RARITY_PENALTY,
  RARITY_LETTER_QUALITY,
  RARITY_NEAR_MISS,
  BORDER_BONUS,
  BORDER_PENALTY,
  FOIL_BONUS,
  FOIL_PENALTY,
  FOIL_MARK_QUALITY,
  FOIL_ALLOWED_AGREEMENT,
  SIGNAL_AGREES,
  SIGNAL_CONTRADICTS,
  SIGNAL_QUALITY,
  CONFIDENT_MARGIN,
  CONFIDENT_SIGNALS,
  IMAGE_ALONE_SIMILARITY,
  NAME_ALONE_SCORE,
  NAME_FIND,
  NAME_CARD_SURE,
  NAME_PICK_LEAD,
  GUESS_MIN_SCORE,
  GUESS_MARGIN,
  GUESS_SIGNALS,
  NO_IDEA_SCORE,
} as const;

export type KnobName = keyof typeof DEFAULT_KNOBS;
export type KnobOverrides = Partial<Record<KnobName, number>>;
type ActiveKnobs = Record<KnobName, number> & { IMAGE_FULL: number; IMAGE_ALONE_MARGIN: number };

function withDerived(values: Record<KnobName, number>): ActiveKnobs {
  return {
    ...values,
    IMAGE_FULL: 2 * values.CONFIDENT_SIMILARITY - values.IMAGE_ZERO,
    IMAGE_ALONE_MARGIN: 2 * values.CONFIDENT_MARGIN,
  };
}

/**
 * What the ranking uses right now: the defaults plus this session's changes.
 * Read it at scoring time (knobs.NAME_WEIGHT), never copy it, so a change in
 * the panel shows on the next scan.
 */
export const knobs: ActiveKnobs = withDerived({ ...DEFAULT_KNOBS });

/**
 * Use these values instead of the defaults (anything left out goes back to
 * its default). Values that aren't finite numbers are ignored.
 */
export function setKnobs(overrides: KnobOverrides): void {
  const next: Record<KnobName, number> = { ...DEFAULT_KNOBS };
  for (const name of Object.keys(DEFAULT_KNOBS) as KnobName[]) {
    const value = overrides[name];
    if (typeof value === "number" && Number.isFinite(value)) next[name] = value;
  }
  Object.assign(knobs, withDerived(next));
}
