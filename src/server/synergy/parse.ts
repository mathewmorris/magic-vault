/**
 * Turns Commander Spellbook and EDHREC answers into the small shapes the deck
 * page shows. Pure functions, so they're tested without the network.
 *
 * Commander Spellbook (https://commanderspellbook.com) is an open, free combo
 * database with a public API. EDHREC (https://edhrec.com) publishes each
 * commander's page as JSON, which is where the synergy picks come from.
 */

/** One combo, trimmed to what the deck page shows. */
export type DeckCombo = {
  /** Commander Spellbook's variant id, e.g. "1414-2730"; the link is built from it. */
  id: string;
  /** Every card the combo uses, in Commander Spellbook's order. */
  cards: string[];
  /** Cards the combo needs that aren't in the deck (empty for a combo in the deck). */
  missing: string[];
  /** Other pieces described rather than named, e.g. "A sacrifice outlet". */
  templates: string[];
  /** What it does: "Infinite mana", "Win the game", ... */
  results: string[];
  /** The steps, as Commander Spellbook writes them. */
  steps: string;
  /** Decks on EDHREC that run the combo, per Commander Spellbook. Higher is more played. */
  popularity: number | null;
  /** Commander Spellbook's power bracket tag, when it has one. */
  bracket: string | null;
};

export type SynergyPick = {
  name: string;
  /** EDHREC's synergy score, -1 to 1: how much more this commander's decks play it than others. */
  synergy: number | null;
  /** Share of this commander's decks that run it, 0 to 1. */
  inclusion: number | null;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value != null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asString = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * A card name to compare by: lower case, and a double-faced card matches by
 * its whole name or its front face, since the two sites and Scryfall don't
 * always agree on which one to use.
 */
export function nameKeys(name: string): string[] {
  const whole = name.trim().toLowerCase();
  const front = whole.split(" // ")[0]!.trim();
  return front === whole ? [whole] : [whole, front];
}

/** A lookup that answers whether a name is in the deck, whole name or front face. */
export function nameSet(names: string[]): (name: string) => boolean {
  const keys = new Set(names.flatMap(nameKeys));
  return (name) => nameKeys(name).some((key) => keys.has(key));
}

/** Commander Spellbook's legality key for a deck format, where it tracks one. */
const SPELLBOOK_LEGALITY: Record<string, string> = {
  commander: "commander",
  brawl: "brawl",
  oathbreaker: "oathbreaker",
  standard: "standard",
  pioneer: "pioneer",
  modern: "modern",
  legacy: "legacy",
  vintage: "vintage",
  pauper: "pauper",
};

function legalIn(variant: Record<string, unknown>, format: string): boolean {
  const key = SPELLBOOK_LEGALITY[format];
  const legalities = asRecord(variant.legalities);
  if (!key || !legalities || !(key in legalities)) return true;
  return legalities[key] !== false;
}

function toCombo(value: unknown, inDeck: (name: string) => boolean): DeckCombo | null {
  const variant = asRecord(value);
  const id = asString(variant?.id);
  if (!variant || !id) return null;
  const cards = asArray(variant.uses).flatMap((use) => {
    const name = asString(asRecord(asRecord(use)?.card)?.name);
    return name ? [name] : [];
  });
  if (cards.length === 0) return null;
  const templates = asArray(variant.requires).flatMap((req) => {
    const name = asString(asRecord(asRecord(req)?.template)?.name);
    return name ? [name] : [];
  });
  const results = asArray(variant.produces).flatMap((produced) => {
    const name = asString(asRecord(asRecord(produced)?.feature)?.name);
    return name ? [name] : [];
  });
  return {
    id,
    cards,
    missing: cards.filter((card) => !inDeck(card)),
    templates,
    results,
    steps: asString(variant.description) ?? "",
    popularity: asNumber(variant.popularity),
    bracket: asString(variant.bracketTag),
  };
}

/** Most played first; ties keep Commander Spellbook's order. */
const byPopularity = (a: DeckCombo, b: DeckCombo) => (b.popularity ?? -1) - (a.popularity ?? -1);

export type DeckCombos = {
  /** Combos with every piece in the deck. */
  inDeck: DeckCombo[];
  /** Combos one card away, inside the deck's colors. */
  oneAway: DeckCombo[];
};

/** Caps so a big deck's answer stays a readable panel. */
export const MAX_IN_DECK = 60;
export const MAX_ONE_AWAY = 40;

/**
 * The deck's combos from one or more pages of Commander Spellbook's
 * find-my-combos answer (`results` holds `included`, `almostIncluded`, ...).
 * Combos that need another color or another commander are left out, and so
 * are ones not legal in the deck's format.
 */
export function readSpellbookCombos(pages: unknown[], deckNames: string[], format: string): DeckCombos {
  const inDeck = nameSet(deckNames);
  const seen = new Set<string>();
  const collect = (key: string) =>
    pages
      .flatMap((page) => asArray(asRecord(asRecord(page)?.results)?.[key]))
      .flatMap((variant) => {
        const record = asRecord(variant);
        if (!record || !legalIn(record, format)) return [];
        const combo = toCombo(record, inDeck);
        if (!combo || seen.has(`${key}:${combo.id}`)) return [];
        seen.add(`${key}:${combo.id}`);
        return [combo];
      });

  // Commander Spellbook already matched these against the deck, so a name
  // spelled a little differently here doesn't drop a combo that's there.
  const included = collect("included").map((combo) => ({ ...combo, missing: [] }));
  const almost = collect("almostIncluded").filter((combo) => combo.missing.length === 1);
  return {
    inDeck: included.sort(byPopularity).slice(0, MAX_IN_DECK),
    oneAway: almost.sort(byPopularity).slice(0, MAX_ONE_AWAY),
  };
}

/** How many synergy picks to keep. */
export const MAX_PICKS = 30;

/** EDHREC's cardlist tags, best first. Any other list fills in after these. */
const PICK_LISTS = ["highsynergycards", "topcards", "gamechangers"];
/** Lists that aren't picks for this deck. */
const SKIP_LISTS = new Set(["newcards"]);

/**
 * EDHREC's best cards for a commander from its page JSON
 * (`container.json_dict.cardlists[].cardviews[]`), minus what the deck
 * already runs. High-synergy cards come first, then the most played.
 */
export function readEdhrecPicks(json: unknown, deckNames: string[]): SynergyPick[] {
  const inDeck = nameSet(deckNames);
  const lists = asArray(asRecord(asRecord(asRecord(json)?.container)?.json_dict)?.cardlists).flatMap((list) => {
    const record = asRecord(list);
    const tag = asString(record?.tag) ?? "";
    return record && !SKIP_LISTS.has(tag) ? [{ tag, views: asArray(record.cardviews) }] : [];
  });
  const rank = (tag: string) => {
    const at = PICK_LISTS.indexOf(tag);
    return at === -1 ? PICK_LISTS.length : at;
  };
  lists.sort((a, b) => rank(a.tag) - rank(b.tag));

  const seen = new Set<string>();
  const picks: SynergyPick[] = [];
  for (const { tag, views } of lists) {
    const fromList: SynergyPick[] = [];
    for (const view of views) {
      const record = asRecord(view);
      const name = asString(record?.name);
      if (!record || !name) continue;
      const key = name.toLowerCase();
      if (seen.has(key) || inDeck(name)) continue;
      seen.add(key);
      const decks = asNumber(record.num_decks);
      const potential = asNumber(record.potential_decks);
      fromList.push({
        name,
        synergy: asNumber(record.synergy),
        inclusion: decks != null && potential ? Math.min(1, decks / potential) : null,
      });
    }
    // Inside the high-synergy list keep EDHREC's order; elsewhere best synergy first.
    if (tag !== "highsynergycards") fromList.sort((a, b) => (b.synergy ?? -1) - (a.synergy ?? -1));
    picks.push(...fromList);
    if (picks.length >= MAX_PICKS) break;
  }
  return picks.slice(0, MAX_PICKS);
}

/**
 * EDHREC's page name for a commander, or a pair of partners: lower case,
 * accents and punctuation dropped, words joined with hyphens, a
 * double-faced card by its front face, and partners sorted by name.
 */
export function edhrecSlug(commanders: string[]): string | null {
  const parts = commanders
    .map((name) =>
      name
        .split(" // ")[0]!
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/['’,.!?"]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, ""),
    )
    .filter((part) => part !== "")
    .sort();
  return parts.length === 0 ? null : parts.join("-");
}
