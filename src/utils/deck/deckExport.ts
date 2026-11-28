import { writeCsv } from "~/utils/import/csv";
import { type DeckBoard } from "./checkDeck";

/**
 * Writing a deck out:
 *
 * - text: "1 Sol Ring" lines, with "Commander", "Deck" and "Sideboard"
 *   headers when the deck has more than a main deck. Moxfield, Archidekt
 *   and this app's own import all read it.
 * - arena: MTG Arena's import, the same sections with "(SET) 123" after
 *   each card.
 * - moxfield: a CSV with Moxfield's column names plus a Board column, which
 *   this app's import reads back onto the right boards.
 */

export const DECK_EXPORT_FORMATS = ["text", "arena", "moxfield"] as const;
export type DeckExportFormat = (typeof DECK_EXPORT_FORMATS)[number];

export interface DeckExportEntry {
  count: number;
  board: DeckBoard;
  card: {
    name: string;
    set: string | null;
    collector_number: string | null;
    layout?: string | null;
  };
}

const SECTION_ORDER: { board: DeckBoard; header: string; moxfield: string }[] = [
  { board: "commander", header: "Commander", moxfield: "commanders" },
  { board: "main", header: "Deck", moxfield: "mainboard" },
  { board: "side", header: "Sideboard", moxfield: "sideboard" },
];

/**
 * Arena knows a two-faced card by its front face ("Delver of Secrets"),
 * but a split card by both halves ("Fire // Ice").
 */
export function arenaName({ name, layout }: DeckExportEntry["card"]): string {
  if (layout === "split") return name;
  const at = name.indexOf(" // ");
  return at > 0 ? name.slice(0, at) : name;
}

function textLine(entry: DeckExportEntry, arena: boolean): string {
  if (!arena) return `${entry.count} ${entry.card.name}`;
  let line = `${entry.count} ${arenaName(entry.card)}`;
  if (entry.card.set) {
    line += ` (${entry.card.set.toUpperCase()})`;
    if (entry.card.collector_number) line += ` ${entry.card.collector_number}`;
  }
  return line;
}

/** The deck as a text list, or as Arena's import when `arena` is on. */
export function toDeckText(entries: DeckExportEntry[], { arena = false }: { arena?: boolean } = {}): string {
  const sections = SECTION_ORDER.map(({ board, header }) => ({
    header,
    lines: entries.filter((entry) => entry.board === board).map((entry) => textLine(entry, arena)),
  })).filter((section) => section.lines.length > 0);

  if (sections.length === 0) return "";
  const onlyMain = sections.length === 1 && sections[0]?.header === "Deck";
  // A plain list of main deck cards needs no header, but Arena always wants "Deck".
  if (onlyMain && !arena) return `${sections[0]?.lines.join("\n") ?? ""}\n`;

  return sections.map(({ header, lines }) => [header, ...lines].join("\n")).join("\n\n") + "\n";
}

export const MOXFIELD_CSV_HEADER = ["Count", "Name", "Edition", "Collector Number", "Foil", "Board"];

/** The deck as a CSV with Moxfield's columns and a Board column. */
export function toMoxfieldCsv(entries: DeckExportEntry[]): string {
  const ordered = SECTION_ORDER.flatMap(({ board, moxfield }) =>
    entries.filter((entry) => entry.board === board).map((entry) => ({ entry, moxfield })),
  );
  return writeCsv([
    MOXFIELD_CSV_HEADER,
    ...ordered.map(({ entry, moxfield }) => [
      entry.count,
      entry.card.name,
      entry.card.set ?? "",
      entry.card.collector_number ?? "",
      "",
      moxfield,
    ]),
  ]);
}

export function exportDeck(entries: DeckExportEntry[], format: DeckExportFormat): string {
  if (format === "moxfield") return toMoxfieldCsv(entries);
  return toDeckText(entries, { arena: format === "arena" });
}

/** A file name for a deck's export, like "atraxa-superfriends.csv". */
export function deckExportFilename(deckName: string | null | undefined, format: DeckExportFormat): string {
  const base = (deckName ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "deck"}.${format === "moxfield" ? "csv" : "txt"}`;
}
