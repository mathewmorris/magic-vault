/**
 * Judge Call's Ask answers, put together from free data: the card's own text
 * and legality and its official rulings from our synced Scryfall data,
 * combos from Commander Spellbook and synergy picks from EDHREC. No language
 * model (paid AI is capped at $0, issue 119), so the answer is the data,
 * picked and ordered for the question.
 */

import type { AskCardRow } from "./findCards";
import {
  formatsIn,
  intentsOf,
  keywordsOf,
  LISTED_FORMATS,
  rankRulings,
  soundsLikeABug,
  type AskFormat,
  type AskIntent,
} from "./question";
import type { CombosResult } from "./spellbook";
import type { SynergyResult } from "./edhrec";

export type AskCard = {
  id: string;
  name: string;
  manaCost: string | null;
  typeLine: string | null;
  text: string | null;
  image: string | null;
  legal: { format: AskFormat; status: string }[];
  canBeCommander: boolean;
};

export type AskAnswer = {
  intro: string;
  cards: AskCard[];
  rulings: { items: { card: string; date: string; text: string }[]; total: number } | null;
  legalityFocus: AskFormat[] | null;
  combos: (CombosResult & { cards: string[] }) | null;
  synergy: (SynergyResult & { card: string }) | null;
  suggestReport: boolean;
};

export type AskDeps = {
  findCards: (question: string) => Promise<AskCardRow[]>;
  rulingsFor: (card: AskCardRow) => Promise<{ published_at: string; comment: string }[] | null>;
  combosWith: (names: string[]) => Promise<CombosResult>;
  synergyFor: (name: string, opts: { asCommander: boolean }) => Promise<SynergyResult>;
};

const IMAGE_HOST = "https://cards.scryfall.io/";

type Face = { name?: unknown; mana_cost?: unknown; type_line?: unknown; oracle_text?: unknown; image_uris?: { small?: unknown; normal?: unknown } };

function faces(row: AskCardRow): Face[] {
  return Array.isArray(row.card_faces) ? (row.card_faces as Face[]) : [];
}

function cardImage(row: AskCardRow): string | null {
  const own = faces(row)[0]?.image_uris?.normal;
  const whole = (row.image_uris as { normal?: unknown } | null)?.normal;
  const url = typeof whole === "string" ? whole : typeof own === "string" ? own : null;
  return url?.startsWith(IMAGE_HOST) ? url : null;
}

function cardText(row: AskCardRow): string | null {
  if (row.oracle_text) return row.oracle_text;
  const parts = faces(row).flatMap((f) =>
    typeof f.oracle_text === "string" && f.oracle_text
      ? [`${typeof f.name === "string" ? `${f.name}: ` : ""}${f.oracle_text}`]
      : [],
  );
  return parts.length ? parts.join("\n\n") : null;
}

function frontType(row: AskCardRow): string {
  const face = faces(row)[0]?.type_line;
  return (typeof face === "string" ? face : row.type_line ?? "").split(" // ")[0] ?? "";
}

/** Legendary creatures, and cards whose text says they can be your commander. */
export function canBeCommander(row: AskCardRow): boolean {
  const type = frontType(row);
  if (/\bLegendary\b/.test(type) && /\bCreature\b/.test(type)) return true;
  return /can be your commander/i.test(cardText(row) ?? "");
}

export function toAskCard(row: AskCardRow, extraFormats: AskFormat[] = []): AskCard {
  const legalities = (row.legalities ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    name: row.name,
    manaCost: row.mana_cost ?? (typeof faces(row)[0]?.mana_cost === "string" ? (faces(row)[0]!.mana_cost as string) : null),
    typeLine: row.type_line,
    text: cardText(row),
    image: cardImage(row),
    legal: [...new Set([...LISTED_FORMATS, ...extraFormats])].flatMap((format) =>
      typeof legalities[format] === "string" ? [{ format, status: legalities[format] as string }] : [],
    ),
    canBeCommander: canBeCommander(row),
  };
}

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The one line the judge opens with. */
export function introFor(intents: AskIntent[], names: string[], bug: boolean, hasRulings = true): string {
  if (names.length === 0) {
    return bug
      ? "That sounds like something in the app is acting up. Want to turn it into a report so it gets fixed?"
      : "I couldn't spot a card in that. Name it in [[double brackets]], like [[Sol Ring]], and I'll dig in.";
  }
  const first = names[0]!;
  if (intents.includes("combos")) {
    return names.length > 1
      ? `Here's what Commander Spellbook has on combos with ${list(names)}.`
      : `Here's what Commander Spellbook has on combos with ${first}.`;
  }
  if (intents.includes("synergy")) return `EDHREC's picks for what goes with ${first}.`;
  if (names.length > 1) {
    return hasRulings
      ? `${list(names)}, side by side, with the rulings closest to your question.`
      : `${list(names)}, side by side.`;
  }
  if (intents.includes("legality")) return `Here's where ${first} is legal.`;
  if (intents.includes("rules")) {
    return hasRulings
      ? `Here's ${first}'s text and the rulings closest to your question.`
      : `Here's ${first}'s text. I couldn't find official rulings on it.`;
  }
  return `Here's ${first}.`;
}

const RULINGS_SHOWN = 3;

export async function answerQuestion(question: string, deps: AskDeps): Promise<AskAnswer> {
  const intents = intentsOf(question);
  const bug = soundsLikeABug(question);
  const rows = await deps.findCards(question);
  const names = rows.map((r) => r.name);
  const asked = formatsIn(question);
  const cards = rows.map((r) => toAskCard(r, asked));

  if (rows.length === 0) {
    return { intro: introFor(intents, [], bug), cards, rulings: null, legalityFocus: null, combos: null, synergy: null, suggestReport: bug };
  }

  const onlyLookups = intents.length > 0 && intents.every((i) => i === "combos" || i === "synergy");
  const wantRulings = !onlyLookups;
  const wantCombos = intents.includes("combos") || rows.length > 1;
  const wantSynergy = intents.includes("synergy");
  const comboNames = names.slice(0, 3);

  const [rulingLists, combos, synergy] = await Promise.all([
    wantRulings ? Promise.all(rows.map((r) => deps.rulingsFor(r).catch(() => null))) : Promise.resolve(null),
    wantCombos ? deps.combosWith(comboNames).catch(() => null) : Promise.resolve(null),
    wantSynergy
      ? deps.synergyFor(rows[0]!.name, { asCommander: canBeCommander(rows[0]!) }).catch(() => null)
      : Promise.resolve(null),
  ]);

  let rulings: AskAnswer["rulings"] = null;
  if (rulingLists) {
    const all = rulingLists.flatMap((items, i) =>
      (items ?? []).map((r) => ({ card: rows[i]!.name, date: r.published_at, text: r.comment })),
    );
    if (all.length > 0) {
      const ranked = rankRulings(all, {
        keywords: keywordsOf(question, names),
        otherNames: (card) => names.filter((n) => n !== card),
      });
      const shown = intents.includes("rules") || rows.length > 1 ? RULINGS_SHOWN : 2;
      rulings = {
        items: ranked.slice(0, shown).map(({ score: _score, ...r }) => r),
        total: all.length,
      };
    }
  }

  return {
    intro: introFor(intents, names, bug, rulings !== null),
    cards,
    rulings,
    legalityFocus: intents.includes("legality") || asked.length > 0 ? (asked.length ? asked : LISTED_FORMATS) : null,
    combos: combos ? { ...combos, cards: comboNames } : null,
    synergy: synergy ? { ...synergy, card: rows[0]!.name } : null,
    suggestReport: bug,
  };
}
