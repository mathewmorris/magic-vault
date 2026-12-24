/**
 * Fetches combos from Commander Spellbook and synergy picks from EDHREC, with
 * a small in-memory cache so a deck page that reloads doesn't ask again.
 * Both are free; nothing here needs a key. A source that's down or slow
 * comes back as null, and the deck page says so instead of failing.
 */
import { createHash } from "crypto";

import { standInPage } from "~/server/edhrec/standIn";
import { edhrecSlug, readEdhrecPicks, readSpellbookCombos, type DeckCombos, type SynergyPick } from "./parse";

const SPELLBOOK_URL = "https://backend.commanderspellbook.com/find-my-combos";
const EDHREC_URL = "https://json.edhrec.com/pages/commanders";

/** Identifies the app without naming anyone. */
const USER_AGENT = "MagicVault/1.0 (deck combos)";
const TIMEOUT_MS = 8_000;
/** Combos for one exact deck list: a few hours, since the list changes as you build. */
const COMBO_TTL_MS = 6 * 60 * 60 * 1000;
/** A commander's EDHREC page changes slowly: a day. */
const EDHREC_TTL_MS = 24 * 60 * 60 * 1000;
/** Pages of find-my-combos to read at most (each holds many combos). */
const MAX_PAGES = 3;
const MAX_ENTRIES = 500;

type Entry<T> = { at: number; value: T };

/** A tiny time-limited cache that forgets its oldest entries past a size. */
function makeCache<T>(ttlMs: number) {
  const entries = new Map<string, Entry<T>>();
  return {
    get(key: string): T | undefined {
      const hit = entries.get(key);
      if (!hit) return undefined;
      if (Date.now() - hit.at > ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key: string, value: T) {
      entries.set(key, { at: Date.now(), value });
      while (entries.size > MAX_ENTRIES) {
        const oldest = entries.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    clear() {
      entries.clear();
    },
  };
}

const comboCache = makeCache<DeckCombos>(COMBO_TTL_MS);
const edhrecCache = makeCache<unknown>(EDHREC_TTL_MS);

/** For tests. */
export function clearSynergyCaches() {
  comboCache.clear();
  edhrecCache.clear();
}

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

/** Only follow `next` links back to Commander Spellbook itself. */
function sameHost(next: unknown): string | null {
  if (typeof next !== "string") return null;
  try {
    const url = new URL(next);
    return url.protocol === "https:" && url.hostname === new URL(SPELLBOOK_URL).hostname ? url.toString() : null;
  } catch {
    return null;
  }
}

export type ComboDeck = {
  format: string;
  commanders: string[];
  main: string[];
};

/**
 * The deck's combos and its near misses, or null when Commander Spellbook
 * can't be reached.
 */
export async function findCombos(deck: ComboDeck): Promise<DeckCombos | null> {
  const commanders = [...new Set(deck.commanders)].sort();
  const main = [...new Set(deck.main)].sort();
  if (commanders.length + main.length === 0) return { inDeck: [], oneAway: [] };

  const key = createHash("sha256")
    .update(JSON.stringify([deck.format, commanders, main]))
    .digest("hex");
  const cached = comboCache.get(key);
  if (cached) return cached;

  const body = JSON.stringify({
    commanders: commanders.map((card) => ({ card, quantity: 1 })),
    main: main.map((card) => ({ card, quantity: 1 })),
  });
  try {
    const pages: unknown[] = [];
    let url: string | null = SPELLBOOK_URL;
    while (url && pages.length < MAX_PAGES) {
      const page = await getJson(url, { method: "POST", body, headers: { "Content-Type": "application/json" } });
      pages.push(page);
      url = sameHost((page as { next?: unknown } | null)?.next);
    }
    const combos = readSpellbookCombos(pages, [...commanders, ...main], deck.format);
    comboCache.set(key, combos);
    return combos;
  } catch (error) {
    console.warn("Commander Spellbook combos failed", error);
    return null;
  }
}

/**
 * EDHREC's picks for the deck's commander(s), minus what the deck runs, or
 * null when EDHREC can't be reached or has no page for them. With standIn
 * (previews, see ~/server/edhrec/standIn) it answers made-up picks and never
 * asks EDHREC.
 */
export async function findSynergyPicks(
  commanders: string[],
  deckNames: string[],
  { standIn = false }: { standIn?: boolean } = {},
): Promise<SynergyPick[] | null> {
  const slug = edhrecSlug(commanders);
  if (!slug) return [];
  if (standIn) return readEdhrecPicks(standInPage("commanders"), deckNames);
  try {
    let page = edhrecCache.get(slug);
    if (page === undefined) {
      page = await getJson(`${EDHREC_URL}/${encodeURIComponent(slug)}.json`);
      edhrecCache.set(slug, page);
    }
    return readEdhrecPicks(page, deckNames);
  } catch (error) {
    console.warn("EDHREC picks failed", error);
    return null;
  }
}

/** Where a commander's EDHREC page lives, for the credit link. */
export function edhrecPageUrl(commanders: string[]): string | null {
  const slug = edhrecSlug(commanders);
  return slug ? `https://edhrec.com/commanders/${slug}` : null;
}
