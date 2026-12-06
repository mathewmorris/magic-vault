/**
 * Combos from Commander Spellbook's public API (backend.commanderspellbook.com),
 * which asks for sparse requests, a named User-Agent and a link back. A few
 * combos per question, cached a day.
 */

import { fetchJson } from "./fetchJson";

export const SPELLBOOK_API = "https://backend.commanderspellbook.com";
export const SPELLBOOK_SITE = "https://commanderspellbook.com";
const DAY = 24 * 60 * 60 * 1000;
const MAX_STEPS_TEXT = 700;

export type AskCombo = {
  id: string;
  url: string;
  cards: string[];
  produces: string[];
  manaNeeded: string | null;
  prerequisites: string | null;
  steps: string | null;
};

export type CombosResult =
  | { status: "ok"; combos: AskCombo[]; total: number; searchUrl: string }
  | { status: "unavailable"; searchUrl: string };

function quoteName(name: string): string {
  return `"${name.replace(/"/g, "")}"`;
}

/** The Spellbook search for combos that use every one of these cards. */
export function spellbookQuery(names: string[], { exact = true } = {}): string {
  return names.map((n) => (exact ? `card:${quoteName(n)}` : quoteName(n))).join(" ");
}

export function spellbookSearchUrl(names: string[]): string {
  return `${SPELLBOOK_SITE}/search/?q=${encodeURIComponent(spellbookQuery(names))}`;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sameCard(a: string, b: string): boolean {
  const front = (n: string) => n.split(" // ")[0]!.trim().toLowerCase();
  return a.toLowerCase() === b.toLowerCase() || front(a) === front(b);
}

/** Variants from a /variants/ response that really use every named card, shaped for the answer. */
export function readCombos(data: unknown, names: string[], limit: number): { combos: AskCombo[]; total: number } {
  const body = data as { count?: unknown; results?: unknown } | null;
  const results = Array.isArray(body?.results) ? (body.results as Record<string, unknown>[]) : [];
  const combos: AskCombo[] = [];
  for (const variant of results) {
    const id = str(variant.id);
    if (!id) continue;
    const uses = Array.isArray(variant.uses) ? (variant.uses as { card?: { name?: unknown } }[]) : [];
    const cards = uses.flatMap((u) => (typeof u.card?.name === "string" ? [u.card.name] : []));
    if (!names.every((n) => cards.some((c) => sameCard(c, n)))) continue;
    const produces = Array.isArray(variant.produces)
      ? (variant.produces as { feature?: { name?: unknown } }[]).flatMap((p) =>
          typeof p.feature?.name === "string" ? [p.feature.name] : [],
        )
      : [];
    const steps = str(variant.description);
    const prerequisites = [str(variant.easyPrerequisites), str(variant.notablePrerequisites)]
      .filter(Boolean)
      .join("\n");
    combos.push({
      id,
      url: `${SPELLBOOK_SITE}/combo/${encodeURIComponent(id)}/`,
      cards,
      produces,
      manaNeeded: str(variant.manaNeeded),
      prerequisites: prerequisites || null,
      steps: steps && steps.length > MAX_STEPS_TEXT ? `${steps.slice(0, MAX_STEPS_TEXT - 1)}…` : steps,
    });
    if (combos.length >= limit) break;
  }
  const total = typeof body?.count === "number" ? body.count : combos.length;
  return { combos, total: Math.max(total, combos.length) };
}

/** The most popular combos that use all of these cards. */
export async function combosWith(
  names: string[],
  { limit = 4, fetchImpl }: { limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<CombosResult> {
  const searchUrl = spellbookSearchUrl(names);
  const url = (exact: boolean) =>
    `${SPELLBOOK_API}/variants/?q=${encodeURIComponent(spellbookQuery(names, { exact }))}&ordering=-popularity&limit=20`;

  let result = await fetchJson(url(true), { ttlMs: DAY, fetchImpl });
  // If Spellbook ever stops taking card:"..." the plain name search still works.
  if (result.status === "bad-request") result = await fetchJson(url(false), { ttlMs: DAY, fetchImpl });
  if (result.status === "not-found") return { status: "ok", combos: [], total: 0, searchUrl };
  if (result.status !== "ok") return { status: "unavailable", searchUrl };
  return { status: "ok", ...readCombos(result.data, names, limit), searchUrl };
}
