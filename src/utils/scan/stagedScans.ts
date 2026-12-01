/**
 * The review list on /scan (house rule 13 on issue 119): with the scanReview
 * flag on, nothing a scan finds goes into the database straight away. Every
 * card (sure, guessed or picked) waits here, a sort of pretend collection,
 * until "Add all" puts it in the chosen collection (and a deck run's deck).
 *
 * Kept in this browser's localStorage, per user, so it survives a refresh,
 * going to another page and closing the tab. Never sent anywhere until Add
 * all. These are the pure parts; useScanCollection holds the state.
 */

import type { MatchOption } from "~/components/scan/ScanMatches";
import type { GuessTier } from "~/utils/recognition/scanLoop";
import type { AddedCard } from "./scanSession";

/** A deck a deck run is building. A new one has no id until Add all makes it. */
export type StagedDeck = { key: string; id: string | null; name: string };

export type StagedCard = AddedCard & {
  /** Tells copies of the same card apart. */
  key: string;
  imageUrl: string | null;
  /** Which printing, e.g. "M21 #157 · EN". */
  detail?: string;
  /** The printing's finishes, when known (the foil toggle only offers these). */
  finishes?: string[];
  /** "nonfoil", "foil" or "etched"; null lets the server pick its usual one. */
  finish: string | null;
  /** Went in on a guess, with what else it might be. */
  guess?: { tier: GuessTier; options: MatchOption[] };
  /** The deck run it came from. */
  deckKey?: string;
  board?: "main" | "commander";
  /** Add all got it into the collection but not the deck yet (so a retry doesn't add it twice). */
  inCollection?: boolean;
};

export type Staging = { cards: StagedCard[]; decks: StagedDeck[] };

export const EMPTY_STAGING: Staging = { cards: [], decks: [] };

/** localStorage key for one user's review list. */
export function stagingKey(userId: string): string {
  return `magic-vault:scan:staged:${userId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStagedCard(value: unknown): value is StagedCard {
  return (
    isObject(value) &&
    typeof value.key === "string" &&
    typeof value.cardId === "string" &&
    typeof value.name === "string" &&
    (value.finish === null || typeof value.finish === "string")
  );
}

function isStagedDeck(value: unknown): value is StagedDeck {
  return (
    isObject(value) &&
    typeof value.key === "string" &&
    typeof value.name === "string" &&
    (value.id === null || typeof value.id === "string")
  );
}

/** A saved review list, or an empty one when there's none or it's unreadable. */
export function parseStaging(raw: string | null): Staging {
  if (!raw) return EMPTY_STAGING;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return EMPTY_STAGING;
    const cards = Array.isArray(parsed.cards) ? parsed.cards.filter(isStagedCard) : [];
    const decks = Array.isArray(parsed.decks) ? parsed.decks.filter(isStagedDeck) : [];
    return { cards, decks };
  } catch {
    return EMPTY_STAGING;
  }
}

export function readStaging(userId: string): Staging {
  try {
    return parseStaging(window.localStorage.getItem(stagingKey(userId)));
  } catch {
    return EMPTY_STAGING;
  }
}

export function writeStaging(userId: string, staging: Staging): void {
  try {
    if (staging.cards.length === 0) window.localStorage.removeItem(stagingKey(userId));
    else window.localStorage.setItem(stagingKey(userId), JSON.stringify(staging));
  } catch {
    // Blocked or full storage: the list still holds until the page closes.
  }
}

let keySeq = 0;
/** A key no other staged card has. */
export function newStagedKey(now = Date.now()): string {
  keySeq += 1;
  return `${now.toString(36)}-${keySeq.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Decks no card points to any more are dropped, except the one a run is building. */
function pruneDecks(staging: Staging, keep: string | null = null): Staging {
  const used = new Set(staging.cards.flatMap((card) => (card.deckKey ? [card.deckKey] : [])));
  const decks = staging.decks.filter((deck) => deck.key === keep || used.has(deck.key));
  return decks.length === staging.decks.length ? staging : { ...staging, decks };
}

export function stageCard(staging: Staging, card: StagedCard): Staging {
  return { ...staging, cards: [...staging.cards, card] };
}

/** Takes off the last card staged (Undo). */
export function unstageLast(staging: Staging, activeDeck: string | null = null): Staging {
  if (staging.cards.length === 0) return staging;
  return pruneDecks({ ...staging, cards: staging.cards.slice(0, -1) }, activeDeck);
}

/** Takes off the latest copy of a card (a deck run's fixed guess). */
export function unstageLatest(staging: Staging, cardId: string, activeDeck: string | null = null): Staging {
  const index = staging.cards.map((card) => card.cardId).lastIndexOf(cardId);
  if (index === -1) return staging;
  return pruneDecks(
    { ...staging, cards: [...staging.cards.slice(0, index), ...staging.cards.slice(index + 1)] },
    activeDeck,
  );
}

/** Takes off one card by its key (Remove in the review list, or once it's added). */
export function unstageKey(staging: Staging, key: string, activeDeck: string | null = null): Staging {
  const cards = staging.cards.filter((card) => card.key !== key);
  return cards.length === staging.cards.length ? staging : pruneDecks({ ...staging, cards }, activeDeck);
}

export function updateStaged(staging: Staging, key: string, change: Partial<StagedCard>): Staging {
  return {
    ...staging,
    cards: staging.cards.map((card) => (card.key === key ? { ...card, ...change, key: card.key } : card)),
  };
}

/** A guess was wrong: the card becomes the option picked, no longer a guess. */
export function swapStaged(staging: Staging, key: string, option: MatchOption): Staging {
  const card = staging.cards.find((entry) => entry.key === key);
  if (!card) return staging;
  return updateStaged(staging, key, {
    cardId: option.id,
    name: option.name,
    imageUrl: option.imageUrl,
    detail: option.detail,
    finishes: option.finishes,
    finish: option.finish ?? (option.finishes ? "nonfoil" : null),
    guess: undefined,
  });
}

/**
 * Makes this card its deck's commander (or, with on false, puts it back in
 * the main deck). A deck has one commander here: picking another moves the
 * old one back.
 */
export function setStagedCommander(staging: Staging, key: string, on: boolean): Staging {
  const card = staging.cards.find((entry) => entry.key === key);
  if (!card?.deckKey) return staging;
  return {
    ...staging,
    cards: staging.cards.map((entry) => {
      if (entry.key === key) return { ...entry, board: on ? "commander" : "main" };
      if (on && entry.deckKey === card.deckKey && entry.board === "commander") return { ...entry, board: "main" };
      return entry;
    }),
  };
}

/** Adds or renames a run's deck. */
export function upsertDeck(staging: Staging, deck: StagedDeck): Staging {
  const exists = staging.decks.some((entry) => entry.key === deck.key);
  return {
    ...staging,
    decks: exists ? staging.decks.map((entry) => (entry.key === deck.key ? deck : entry)) : [...staging.decks, deck],
  };
}

/** The finishes the foil toggle switches between, or null when there's no choice. */
export function foilChoice(card: Pick<StagedCard, "finishes">): { plain: string; shiny: string } | null {
  const finishes = card.finishes;
  if (!finishes) return { plain: "nonfoil", shiny: "foil" };
  const shiny = finishes.find((finish) => finish !== "nonfoil");
  return finishes.includes("nonfoil") && shiny ? { plain: "nonfoil", shiny } : null;
}
