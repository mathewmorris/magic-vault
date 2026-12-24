/**
 * Cards that go with a card, from EDHREC. EDHREC has no official API, so this
 * reads the same public JSON its own pages load (json.edhrec.com), cached a
 * day, and every answer links back to the EDHREC page it came from.
 */

import { standInPage } from "~/server/edhrec/standIn";
import { fetchJson } from "./fetchJson";

export const EDHREC_JSON = "https://json.edhrec.com/pages";
export const EDHREC_SITE = "https://edhrec.com";
const DAY = 24 * 60 * 60 * 1000;

/** EDHREC's page slug: "Atraxa, Praetors' Voice" -> "atraxa-praetors-voice", front face only. */
export function edhrecSlug(name: string): string {
  return (name.split(" // ")[0] ?? name)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/æ/gi, "ae")
    .toLowerCase()
    .replace(/['’",.!?:;()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type SynergyCard = { name: string; url: string; lift: number | null; inclusion: number | null };
export type SynergyList = { label: string; cards: SynergyCard[] };
export type SynergyResult =
  /** testData: made up, not EDHREC's (previews only). */
  | { status: "ok"; pageUrl: string; asCommander: boolean; lists: SynergyList[]; testData?: boolean }
  | { status: "none"; pageUrl: string; asCommander: boolean }
  | { status: "unavailable"; pageUrl: string; asCommander: boolean };

type CardView = { name?: unknown; sanitized?: unknown; synergy?: unknown; lift?: unknown; inclusion?: unknown; num_decks?: unknown; potential_decks?: unknown };
type CardList = { header?: unknown; tag?: unknown; cardviews?: unknown };

function cardListsOf(data: unknown): CardList[] {
  const root = data as { container?: { json_dict?: { cardlists?: unknown } }; cardlists?: unknown } | null;
  const lists = root?.container?.json_dict?.cardlists ?? root?.cardlists;
  return Array.isArray(lists) ? (lists as CardList[]) : [];
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toCard(view: CardView): SynergyCard | null {
  if (typeof view.name !== "string" || !view.name.trim()) return null;
  const slug = typeof view.sanitized === "string" && view.sanitized ? view.sanitized : edhrecSlug(view.name);
  const decks = num(view.num_decks);
  const potential = num(view.potential_decks);
  return {
    name: view.name,
    url: `${EDHREC_SITE}/cards/${encodeURIComponent(slug)}`,
    lift: num(view.lift) ?? num(view.synergy),
    inclusion: decks !== null && potential ? Math.round((decks / potential) * 100) : num(view.inclusion),
  };
}

function label(list: CardList): string {
  return typeof list.header === "string" ? list.header : typeof list.tag === "string" ? list.tag : "";
}

/**
 * The lists worth showing from an EDHREC page: its high synergy (or high lift)
 * cards first, then, on a card page, the commanders that play it most. Read
 * by heading or tag, so a renamed list doesn't break the answer.
 */
export function readSynergy(data: unknown, { perList = 8, exclude = [] as string[] } = {}): SynergyList[] {
  const lists = cardListsOf(data);
  const skip = new Set(exclude.map((n) => n.toLowerCase()));
  const pick = (pattern: RegExp, name: string): SynergyList | null => {
    const list = lists.find((l) => pattern.test(`${label(l)} ${typeof l.tag === "string" ? l.tag : ""}`));
    if (!list || !Array.isArray(list.cardviews)) return null;
    const cards = (list.cardviews as CardView[])
      .map(toCard)
      .filter((c): c is SynergyCard => c !== null && !skip.has(c.name.toLowerCase()))
      .slice(0, perList);
    return cards.length ? { label: name, cards } : null;
  };
  return [
    pick(/synergy|lift/i, "Plays well with"),
    pick(/top ?commanders/i, "Commanders that run it"),
  ].filter((l): l is SynergyList => l !== null);
}

/**
 * EDHREC's picks for a card: its commander page when it can lead a deck
 * (asCommander), otherwise its card page. Falls back from a commander page
 * that doesn't exist to the card page. With standIn (previews, see
 * ~/server/edhrec/standIn) it answers made-up picks and never asks EDHREC.
 */
export async function synergyFor(
  name: string,
  { asCommander, standIn = false, fetchImpl }: { asCommander: boolean; standIn?: boolean; fetchImpl?: typeof fetch },
): Promise<SynergyResult> {
  const slug = edhrecSlug(name);
  const tryPage = async (kind: "commanders" | "cards"): Promise<SynergyResult> => {
    const pageUrl = `${EDHREC_SITE}/${kind}/${slug}`;
    const commander = kind === "commanders";
    const result = standIn
      ? { status: "ok" as const, data: standInPage(kind) }
      : await fetchJson(`${EDHREC_JSON}/${kind}/${slug}.json`, { ttlMs: DAY, fetchImpl });
    if (result.status === "ok") {
      const lists = readSynergy(result.data, { exclude: [name] });
      return lists.length
        ? { status: "ok", pageUrl, asCommander: commander, lists, ...(standIn ? { testData: true } : {}) }
        : { status: "none", pageUrl, asCommander: commander };
    }
    if (result.status === "not-found" || result.status === "bad-request") {
      return { status: "none", pageUrl, asCommander: commander };
    }
    return { status: "unavailable", pageUrl, asCommander: commander };
  };

  if (asCommander) {
    const asLeader = await tryPage("commanders");
    if (asLeader.status !== "none") return asLeader;
  }
  return tryPage("cards");
}
