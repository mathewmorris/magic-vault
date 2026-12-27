/**
 * Who can be in the commander zone together. One commander, or two when the
 * cards' own rules text says so (CR 702.124): Partner, "Partner with",
 * Friends forever and the other "Partner—" kinds, a Background, or a
 * Doctor's companion. Read from the text, so new partners work without a list.
 */

export type CommanderCard = {
  name: string;
  type_line: string | null;
  oracle_text: string | null;
  /** Two-faced cards keep their text here. Only the front face counts in the commander zone. */
  card_faces?: unknown;
};

type Face = { name?: unknown; type_line?: unknown; oracle_text?: unknown };

function front(card: CommanderCard) {
  const face = Array.isArray(card.card_faces) ? (card.card_faces[0] as Face | null | undefined) : undefined;
  const pick = (own: string | null, faced: unknown) => own ?? (typeof faced === "string" ? faced : null);
  return {
    name: card.name.split(" // ")[0]!,
    type: (pick(card.type_line, face?.type_line) ?? "").split(" // ")[0]!,
    text: pick(card.oracle_text, face?.oracle_text),
  };
}

/** Ability lines only: reminder text in brackets is dropped, and curly quotes and dashes are made plain. */
function abilities(text: string): string[] {
  return text
    .replace(/\([^)]*\)/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[—–]/g, "-")
    .split("\n")
    .map((line) => line.trim().toLowerCase());
}

/** "partner", "partner-friends forever" and so on: two cards with the same one can pair up. */
function partnerKind(lines: string[]): string | null {
  for (const line of lines) {
    if (line === "partner") return line;
    if (line === "friends forever") return "partner-friends forever";
    const kind = /^partner\s*-\s*(.+)$/.exec(line)?.[1];
    if (kind) return `partner-${kind}`;
  }
  return null;
}

const partnerWith = (lines: string[]) =>
  lines.map((line) => /^partner with (.+)$/.exec(line)?.[1]).find((name) => name !== undefined) ?? null;

const plainName = (name: string) => name.replace(/[’‘]/g, "'").toLowerCase();
const isBackground = (type: string) => /\bBackground\b/.test(type);
/** A Doctor is a "Time Lord Doctor" with no other creature type. */
const isDoctor = (type: string) => /^Legendary .*Creature\s*[—–-]\s*Time Lord Doctor$/.test(type.trim());

/**
 * Whether two cards can be commanders together. Null when a card's text
 * hasn't been synced yet, so there's nothing to go by.
 */
export function canShareCommandZone(a: CommanderCard, b: CommanderCard): boolean | null {
  const [one, two] = [front(a), front(b)];
  if (one.text === null || two.text === null) return null;
  const [first, second] = [abilities(one.text), abilities(two.text)];

  const kind = partnerKind(first);
  if (kind !== null && kind === partnerKind(second)) return true;
  if (partnerWith(first) === plainName(two.name) && partnerWith(second) === plainName(one.name)) return true;

  const together = (lines: string[], other: string) =>
    (lines.includes("choose a background") && isBackground(other)) ||
    (lines.includes("doctor's companion") && isDoctor(other));
  return together(first, two.type) || together(second, one.type);
}

/** The formats this goes for. Oathbreaker's zone also holds a signature spell, so it's left alone. */
export function limitsCommanders(format: string): boolean {
  return format === "commander" || format === "brawl";
}

/**
 * Why a card can't join the ones already in the commander zone, in plain
 * words with no full stop, or null when it can. `current` has one entry per copy.
 */
export function commanderRefusal(format: string, current: CommanderCard[], adding: CommanderCard): string | null {
  if (!limitsCommanders(format) || current.length === 0) return null;
  const name = front(adding).name;
  if (current.some((card) => card.name === adding.name)) return `${name} is already the commander, and only one copy can be`;
  if (current.length > 1) return `This deck already has two commanders, so ${name} can't be one too`;

  const held = current[0]!;
  if (canShareCommandZone(held, adding) !== false) return null;
  const heldName = front(held).name;
  const wants = [held, adding].flatMap((card) => {
    const only = /^partner with (.+?)(?:\s*\(|$)/im.exec(front(card).text ?? "")?.[1];
    return only ? [`${front(card).name} only partners with ${only}`] : [];
  })[0];
  return wants
    ? `${heldName} and ${name} can't be commanders together: ${wants}`
    : `${heldName} is already the commander. A second one only works when the cards say they pair up, like Partner, and ${heldName} and ${name} don't`;
}
