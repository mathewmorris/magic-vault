/** The sections a deck list is split into, in the order they're shown. */
export const CARD_TYPE_GROUPS = [
  "creatures",
  "instants",
  "sorceries",
  "artifacts",
  "enchantments",
  "planeswalkers",
  "lands",
  "other",
] as const;
export type CardTypeGroup = (typeof CARD_TYPE_GROUPS)[number];

export const CARD_TYPE_GROUP_LABELS: Record<CardTypeGroup, string> = {
  creatures: "Creatures",
  instants: "Instants",
  sorceries: "Sorceries",
  artifacts: "Artifacts",
  enchantments: "Enchantments",
  planeswalkers: "Planeswalkers",
  lands: "Lands",
  other: "Other",
};

// When a card has several types, the first match here wins: an artifact
// creature is a creature, an artifact land is a land.
const PRECEDENCE: [CardTypeGroup, string][] = [
  ["creatures", "Creature"],
  ["planeswalkers", "Planeswalker"],
  ["lands", "Land"],
  ["instants", "Instant"],
  ["sorceries", "Sorcery"],
  ["artifacts", "Artifact"],
  ["enchantments", "Enchantment"],
];

/** The front face's type line, cut at the dash: "Artifact Creature" and "Elf Druid". */
function frontTypes(typeLine: string | null): { types: string[]; subtypes: string } {
  const front = typeLine?.split(" // ")[0] ?? "";
  const [types = "", subtypes = ""] = front.split("—");
  return { types: types.split(/\s+/), subtypes: subtypes.trim() };
}

/**
 * Every type a card has, the one that picks its deck section first: an
 * artifact creature is a creature and an artifact. Double-faced and split
 * cards go by their front face ("Instant // Land" is an instant).
 */
export function cardTypeGroups(typeLine: string | null): [CardTypeGroup, ...CardTypeGroup[]] {
  // Only the types before the dash, so a subtype can't be mistaken for one.
  const { types } = frontTypes(typeLine);
  const [first, ...rest] = PRECEDENCE.filter(([, type]) => types.includes(type)).map(([group]) => group);
  return first ? [first, ...rest] : ["other"];
}

/** Which deck section a card goes in: the first of its types. */
export function cardTypeGroup(typeLine: string | null): CardTypeGroup {
  return cardTypeGroups(typeLine)[0];
}

export function isCardTypeGroup(value: unknown): value is CardTypeGroup {
  return CARD_TYPE_GROUPS.some((group) => group === value);
}

/** Does a card pass the type filter? Null is "All types". */
export function matchesType(typeLine: string | null, wanted: CardTypeGroup | null): boolean {
  return wanted === null || cardTypeGroups(typeLine).includes(wanted);
}

/** The types in a list of cards, in deck order, for the type filter to offer. */
export function typesIn(typeLines: (string | null)[]): CardTypeGroup[] {
  const present = new Set(typeLines.flatMap((typeLine) => cardTypeGroups(typeLine)));
  return CARD_TYPE_GROUPS.filter((group) => present.has(group));
}

/**
 * Sorts by type in the order the deck page shows its sections, then by
 * subtype, so Elves sit together, and so do Auras. Cards with no subtype come
 * first in their type.
 */
export function compareTypes(a: string | null, b: string | null): number {
  const rank = (typeLine: string | null) => CARD_TYPE_GROUPS.indexOf(cardTypeGroup(typeLine));
  return rank(a) - rank(b) || frontTypes(a).subtypes.localeCompare(frontTypes(b).subtypes);
}

/**
 * Sorts lands ahead of everything else. A land here is whatever sits in the
 * deck page's Lands section, so the deck and collection pages always agree.
 */
export function compareLandsFirst(a: string | null, b: string | null): number {
  const rank = (typeLine: string | null) => (cardTypeGroup(typeLine) === "lands" ? 0 : 1);
  return rank(a) - rank(b);
}
