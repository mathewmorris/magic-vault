/**
 * Reading a Judge Call question without a language model: which cards it
 * names, what kind of answer it wants, and whether it's really a bug report.
 * All plain functions, so they're easy to test.
 */

export type AskIntent = "combos" | "synergy" | "rules" | "legality";

/** Lowercase, no accents, anything that isn't a letter or digit turned into one space, padded with spaces. */
export function normalize(text: string): string {
  const flat = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/æ/gi, "ae")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return ` ${flat} `;
}

/** Names written as [[Card Name]], the way people tag cards in chat. */
export function bracketedNames(question: string): string[] {
  const names = [...question.matchAll(/\[\[([^[\]]{2,141})\]\]/g)].map((m) => m[1]!.trim());
  return [...new Set(names.filter(Boolean))];
}

const INTENT_PATTERNS: [AskIntent, RegExp][] = [
  ["combos", /\b(combos?|comboing|infinite|infinitely|go(es)? off|win ?cons?|loops?|loop with)\b/],
  [
    "synergy",
    /\b(synerg\w*|goes? (well |good )?with|works? (well |good )?with|good with|pairs? (well )?with|build around|what (else )?should i (play|run|add)|what to (play|run|add)|recommend\w*|suggest\w*|staples?|support cards?|lift)\b/,
  ],
  ["legality", /\b(legal|illegal|banned|bans?|ban ?list|restricted|allowed)\b/],
  [
    "rules",
    /\b(rules?|rulings?|how does|how do|what happens|can i|can you|can it|does it|do i|does that|interact\w*|stack|triggers?|resolve\w*|counter\w*|copy|copies|target\w*|when|if)\b/,
  ],
];

/** Every kind of answer the question asks for, in the order above. */
export function intentsOf(question: string): AskIntent[] {
  const text = normalize(question);
  return INTENT_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([intent]) => intent);
}

const BUG_PATTERN =
  /\b(bug|bugs|broken|crash\w*|error|errors|doesnt work|does not work|not working|wont (load|open|work|save)|cant (click|load|open|save|scan|sign|log)|button|glitch\w*|stuck|freez\w*|blank|spinner|loading forever|404|500)\b/;

/** Sounds like something in the app is broken rather than a card question. */
export function soundsLikeABug(question: string): boolean {
  return BUG_PATTERN.test(normalize(question));
}

const FORMATS = [
  "commander",
  "standard",
  "pioneer",
  "modern",
  "legacy",
  "vintage",
  "pauper",
  "brawl",
  "historic",
  "oathbreaker",
] as const;
export type AskFormat = (typeof FORMATS)[number];
/** The formats a card answer lists, most asked about first. */
export const LISTED_FORMATS: AskFormat[] = ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper"];

/** Formats the question names ("edh" counts as commander). */
export function formatsIn(question: string): AskFormat[] {
  const text = normalize(question).replace(/ (edh|cedh) /g, " commander ");
  return FORMATS.filter((format) => text.includes(` ${format} `));
}

/** A card name in the form the question is matched against: front face only for "A // B". */
export function matchKey(name: string): string {
  return normalize(name.split(" // ")[0] ?? name);
}

export type NameHit = { name: string; start: number; end: number };

/**
 * The card names the question mentions, out of `names` (candidates the
 * database found inside it). Whole words only, the longest name wins where
 * two overlap ("Lightning Bolt" over "Bolt"), and a one-word name only counts
 * when it's capitalised in the question, so "can I turn this" doesn't find
 * "Turn // Burn". Bracketed names always count. In question order.
 */
export function namesInQuestion(question: string, names: string[], limit = 4): string[] {
  const text = normalize(question);
  const bracketed = new Set(bracketedNames(question).map(matchKey));
  const hits: NameHit[] = [];
  for (const name of new Set(names)) {
    const key = matchKey(name);
    if (key.trim().length < 3) continue;
    const oneWord = !key.trim().includes(" ");
    let from = 0;
    for (;;) {
      const at = text.indexOf(key, from);
      if (at < 0) break;
      from = at + 1;
      if (oneWord && !bracketed.has(key) && !capitalisedInQuestion(question, key.trim())) continue;
      hits.push({ name, start: at, end: at + key.length });
      break;
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: NameHit[] = [];
  for (const hit of hits) {
    // Keys are padded with spaces, so neighbours share one space: overlap means more than that.
    if (kept.some((k) => hit.start < k.end - 1 && k.start < hit.end - 1)) continue;
    kept.push(hit);
  }
  return kept
    .sort((a, b) => a.start - b.start)
    .slice(0, limit)
    .map((hit) => hit.name);
}

function capitalisedInQuestion(question: string, word: string): boolean {
  const flat = question.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${word[0]!.toUpperCase()}${escapeRegExp(word.slice(1))}(?![A-Za-z0-9])`);
  return pattern.test(flat);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STOPWORDS = new Set(
  "the and that this with what when does have your from into they them then than will would could should there their about which while card cards play"
    .split(/\s+/),
);

/** The question's own words worth matching rulings on: four letters or more, not filler, not the card names. */
export function keywordsOf(question: string, cardNames: string[]): string[] {
  const names = new Set(cardNames.flatMap((n) => matchKey(n).trim().split(" ")));
  const words = normalize(question).trim().split(" ");
  return [...new Set(words.filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !names.has(w)))];
}

export type RankedRuling = { date: string; text: string; card: string; score: number };

/**
 * Rulings ranked for the question: a mention of another card in the question
 * counts most, then the question's own words. Ties keep the newest first.
 */
export function rankRulings(
  rulings: { date: string; text: string; card: string }[],
  { keywords, otherNames }: { keywords: string[]; otherNames: (card: string) => string[] },
): RankedRuling[] {
  return rulings
    .map((ruling) => {
      const text = normalize(ruling.text);
      const mentions = otherNames(ruling.card).filter((n) => text.includes(matchKey(n))).length;
      const words = keywords.filter((w) => text.includes(` ${w}`)).length;
      return { ...ruling, score: mentions * 3 + words };
    })
    .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
}

/**
 * The question a tap on a combo piece asks in the Ask tab, so the judge shows
 * that card and the combos it's in. Bracketed, so the name is always found.
 */
export function comboQuestionFor(name: string): string {
  return `What combos with [[${name}]]?`;
}
