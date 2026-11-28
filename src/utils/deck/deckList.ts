import { readCsv } from "~/utils/import/csv";
import { headerKey } from "~/utils/import/csvFormats";
import { looksLikeCsv, parseImport } from "~/utils/import";
import { parseTextLine } from "~/utils/import/text";
import {
  type ImportFormat,
  type ImportLineError,
  type ImportRow,
} from "~/utils/import/types";
import { type DeckBoard } from "./checkDeck";

/**
 * Reading a pasted deck list into lines with a board each. Card lines are
 * read by the collection importer's parseTextLine (counts, "(SET) 123",
 * "*F*" and friends), so this file only works out which board each line is
 * on. It reads:
 *
 * - Moxfield, Archidekt and MTGO text: "1 Sol Ring", "1x Sol Ring (C21) 263 *F*",
 *   with the sideboard after one blank line the way MTGO writes it;
 * - MTG Arena exports, with "Commander", "Deck", "Sideboard" and "Companion"
 *   sections (and "About" / "Name ..." at the top, skipped);
 * - "SB: 2 Duress" for one sideboard card, "*CMDR*" for a commander, and
 *   Archidekt's "[Commander]" or "[Sideboard]" categories;
 * - "Maybeboard" sections, which go on the sideboard since decks here have
 *   main, side and commander only;
 * - category headers like "// Creatures" or "Creatures (20)", skipped;
 * - Moxfield or Archidekt CSVs, with a Board (or Section, Category) column
 *   when there is one and the main deck when there isn't.
 */

/** One card line of a deck list, ready to match. */
export interface DeckListRow extends ImportRow {
  board: DeckBoard;
}

/** The short form of a line: what it asks for and where it goes. */
export interface DeckListLine {
  board: DeckBoard;
  count: number;
  name: string;
  set?: string;
  collectorNumber?: string;
  foil?: boolean;
}

export interface ParsedDeckList {
  format: ImportFormat;
  rows: DeckListRow[];
  errors: ImportLineError[];
}

// Section names, compared in lower case with "(N)" and ":" taken off.
const SECTIONS: Record<string, DeckBoard | "skip"> = {
  deck: "main",
  main: "main",
  maindeck: "main",
  "main deck": "main",
  mainboard: "main",
  "main board": "main",
  sideboard: "side",
  "side board": "side",
  side: "side",
  sb: "side",
  companion: "side",
  companions: "side",
  maybeboard: "side",
  "maybe board": "side",
  maybe: "side",
  considering: "side",
  commander: "commander",
  commanders: "commander",
  tokens: "skip",
  token: "skip",
  attractions: "skip",
  stickers: "skip",
  about: "skip",
};

const sectionKey = (text: string) =>
  text
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/:$/, "")
    .trim();

/** The section a header line starts, or undefined when it isn't one. */
function sectionOf(line: string): DeckBoard | "skip" | undefined {
  const text = line.startsWith("//") ? line.slice(2).trim() : line;
  return SECTIONS[sectionKey(text)];
}

// "Creatures (20)", "Instants (8)": a category with a count and no card count in front.
const CATEGORY_HEADER = /^[A-Za-z][A-Za-z ,'&/-]*\s*\(\d+\)\s*:?$/;
const SIDEBOARD_PREFIX = /^SB:\s*/i;
const COMMANDER_MARKER = /\*CMDR\*/i;
// Archidekt's "[Commander{top}]" or "[Ramp,Sideboard{noDeck}]", maybe followed by "^tag^".
const ARCHIDEKT_CATEGORIES = /\[([^\]]*)\](?:\s+\^[^^]*\^)?\s*$/;

function boardFromWords(text: string): DeckBoard | undefined {
  const words = text
    .split(",")
    .map((word) => sectionKey(word.replace(/\{[^}]*\}/g, "")))
    .map((word) => SECTIONS[word]);
  if (words.includes("commander")) return "commander";
  if (words.includes("side")) return "side";
  return undefined;
}

type Kind = "blank" | "header" | "category" | "card";

interface Classified {
  kind: Kind;
  line: string;
  section?: DeckBoard | "skip";
}

function classify(line: string): Classified {
  const trimmed = line.trim();
  if (trimmed === "") return { kind: "blank", line };
  const section = sectionOf(trimmed);
  if (section !== undefined && (trimmed.startsWith("//") || !/^\d/.test(trimmed))) {
    return { kind: "header", line, section };
  }
  if (trimmed.startsWith("//") || trimmed.startsWith("#")) return { kind: "category", line };
  if (CATEGORY_HEADER.test(trimmed)) return { kind: "category", line };
  return { kind: "card", line };
}

function parseDeckText(text: string): ParsedDeckList {
  const lines = text.split(/\r\n|\r|\n/).map(classify);

  // MTGO puts the sideboard after one blank line, with no headers at all.
  // So a list with no headers or categories and exactly two blocks of cards
  // has a sideboard; any other blank lines are just spacing.
  const hasHeaders = lines.some((line) => line.kind === "header" || line.kind === "category");
  let blocks = 0;
  let inBlock = false;
  for (const line of lines) {
    if (line.kind === "card" && !inBlock) blocks += 1;
    inBlock = line.kind === "card";
  }
  const blankMeansSideboard = !hasHeaders && blocks === 2;

  const rows: DeckListRow[] = [];
  const errors: ImportLineError[] = [];
  let section: DeckBoard | "skip" = "main";
  let seenCards = false;
  let afterBlank = false;

  for (let index = 0; index < lines.length; index++) {
    const entry = lines[index];
    if (!entry) continue;
    const { kind, line, section: header } = entry;
    const lineNumber = index + 1;
    if (kind === "blank") {
      if (seenCards) afterBlank = true;
      continue;
    }
    if (kind === "header" && header !== undefined) {
      section = header;
      continue;
    }
    // Arena's "About" section holds "Name My Deck"; the others hold tokens and such.
    if (kind === "category" || section === "skip") continue;

    if (blankMeansSideboard && afterBlank && section === "main") section = "side";

    let board: DeckBoard = section;
    let cardLine = line.trim();
    if (SIDEBOARD_PREFIX.test(cardLine)) {
      board = "side";
      cardLine = cardLine.replace(SIDEBOARD_PREFIX, "");
    }
    if (COMMANDER_MARKER.test(cardLine)) board = "commander";
    const categories = ARCHIDEKT_CATEGORIES.exec(cardLine);
    const fromCategories = categories?.[1] ? boardFromWords(categories[1]) : undefined;
    if (fromCategories) board = fromCategories;

    const parsed = parseTextLine(cardLine, lineNumber);
    if ("message" in parsed) {
      errors.push({ ...parsed, raw: line });
      continue;
    }
    seenCards = true;
    rows.push({ ...parsed, raw: line, board });
  }

  return { format: "text", rows, errors };
}

const BOARD_COLUMNS = ["board", "section", "categories", "category"];

function boardFromColumn(value: string): DeckBoard {
  const key = sectionKey(value);
  const known = SECTIONS[key];
  if (known === "commander" || known === "side" || known === "main") return known;
  return boardFromWords(value) ?? "main";
}

function parseDeckCsv(text: string): ParsedDeckList {
  // Throws ImportParseError for a CSV whose columns aren't any site's.
  const parsed = parseImport(text, "csv");

  const records = readCsv(text);
  const keys = (records[0]?.fields ?? []).map(headerKey);
  const column = BOARD_COLUMNS.map((name) => keys.indexOf(name)).find((at) => at !== -1);
  const boards = new Map<number, DeckBoard>();
  if (column !== undefined) {
    for (const record of records.slice(1)) {
      boards.set(record.lineNumber, boardFromColumn(record.fields[column] ?? ""));
    }
  }

  return {
    format: parsed.format,
    rows: parsed.rows.map((row) => ({ ...row, board: boards.get(row.lineNumber) ?? "main" })),
    errors: parsed.errors,
  };
}

/**
 * Reads a pasted deck list or deck CSV. Throws ImportParseError when a CSV
 * can't be read at all; card lines that can't be read come back in `errors`.
 */
export function parseDeckList(text: string): ParsedDeckList {
  return looksLikeCsv(text) ? parseDeckCsv(text) : parseDeckText(text);
}

/** A row in the short form: board, count, name and the printing it asked for. */
export function toDeckListLine(row: DeckListRow): DeckListLine {
  return {
    board: row.board,
    count: row.quantity,
    name: row.name,
    ...(row.setCode ? { set: row.setCode } : {}),
    ...(row.collectorNumber ? { collectorNumber: row.collectorNumber } : {}),
    ...(row.finish !== "nonfoil" ? { foil: true } : {}),
  };
}
