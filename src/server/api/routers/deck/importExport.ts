import { Prisma, type PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure } from "~/server/api/trpc";
import { verifyDeckOwnership, verifyDeckReadAccess } from "~/server/api/util";
import { matchImportRows, smallImage, type ImportCard } from "~/server/collectionImport";
import { changeDeck } from "~/server/copies/deckMoves";
import { parseBoard, sideboardRefusal, type DeckBoard } from "~/utils/deck/checkDeck";
import { DECK_EXPORT_FORMATS, exportDeck } from "~/utils/deck/deckExport";
import { parseDeckList, type ParsedDeckList } from "~/utils/deck/deckList";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { ImportParseError, MAX_IMPORT_ROWS, MAX_IMPORT_TEXT_LENGTH } from "~/utils/import/types";
import { type MatchCard, type MatchResult } from "~/utils/import/match";

/** The most copies of one card on one board, same as the deck editor allows. */
export const MAX_DECK_COPIES = 250;

const deckListText = z
  .string()
  .max(MAX_IMPORT_TEXT_LENGTH, "That's too much text for one import (the limit is about 1 MB)");

interface ReadDeckList {
  parsed: ParsedDeckList;
  result: MatchResult<ImportCard>;
  boardOf: (lineNumber: number) => DeckBoard;
}

/**
 * Parses a deck list and matches its lines to cards. Decks don't keep a
 * finish, so every line is matched as non-foil: a "*F*" line never fails
 * because a printing has no foil.
 *
 * In a format with no sideboard (Commander, Brawl, Oathbreaker), lines that
 * would land on the sideboard (Sideboard, Maybeboard, "SB:") are moved from
 * matched to unmatched with the reason, so they're shown as left out.
 */
async function readDeckList(
  prisma: Pick<PrismaClient, "card">,
  text: string,
  format: string,
): Promise<ReadDeckList> {
  let parsed: ParsedDeckList;
  try {
    parsed = parseDeckList(text);
  } catch (error) {
    if (error instanceof ImportParseError) {
      throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
    }
    throw error;
  }

  if (parsed.rows.length > MAX_IMPORT_ROWS) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `That's ${parsed.rows.length} lines; one import can take up to ${MAX_IMPORT_ROWS}. Split it up.`,
    });
  }

  const boards = new Map<number, DeckBoard>(parsed.rows.map((row) => [row.lineNumber, row.board]));
  const result = await matchImportRows(
    prisma,
    parsed.rows.map((row) => ({ ...row, finish: "nonfoil" as const })),
  );

  const boardOf = (lineNumber: number) => boards.get(lineNumber) ?? "main";
  return { parsed, result: leaveOutSideboard(result, boardOf, format), boardOf };
}

/** Moves sideboard lines to unmatched when the deck's format has no sideboard. */
export function leaveOutSideboard<C extends MatchCard>(
  result: MatchResult<C>,
  boardOf: (lineNumber: number) => DeckBoard,
  format: string,
): MatchResult<C> {
  const refusal = sideboardRefusal(format);
  if (!refusal) return result;

  const onSide = result.matched.filter(({ row }) => boardOf(row.lineNumber) === "side");
  if (onSide.length === 0) return result;

  return {
    matched: result.matched.filter(({ row }) => boardOf(row.lineNumber) !== "side"),
    unmatched: [
      ...result.unmatched,
      ...onSide.map(({ row }) => ({ row, reason: `${refusal}, so sideboard and maybeboard lines are left out` })),
    ],
  };
}

export interface DeckImportEntry {
  cardId: string;
  board: DeckBoard;
  count: number;
}

/**
 * Folds matched lines into one entry per card and board, adding counts and
 * capping each at MAX_DECK_COPIES. Entries keep the order each first showed
 * up in.
 */
export function mergeDeckEntries(lines: DeckImportEntry[]): DeckImportEntry[] {
  const merged = new Map<string, DeckImportEntry>();
  for (const line of lines) {
    const key = `${line.cardId}\u0000${line.board}`;
    const existing = merged.get(key);
    if (existing) existing.count = Math.min(existing.count + line.count, MAX_DECK_COPIES);
    else merged.set(key, { ...line, count: Math.min(line.count, MAX_DECK_COPIES) });
  }
  return Array.from(merged.values());
}

/**
 * One statement that adds every entry to a deck: new cards are inserted,
 * cards already on that board get the count added on, never past
 * MAX_DECK_COPIES. New entries get createdAt a millisecond apart so they
 * keep the list's order. `entries` must have one row per card and board
 * (see mergeDeckEntries).
 */
export function deckImportUpsertSql(deckId: string, entries: DeckImportEntry[]): Prisma.Sql {
  return Prisma.sql`
    INSERT INTO "CardsOnDecks" ("deckId", "cardId", "board", "count", "createdAt", "updatedAt")
    SELECT ${deckId}, t."cardId", t."board", t."count",
           (now() AT TIME ZONE 'UTC') + (t."position" - 1) * INTERVAL '1 millisecond',
           now() AT TIME ZONE 'UTC'
    FROM unnest(
      ${entries.map((entry) => entry.cardId)}::text[],
      ${entries.map((entry) => entry.board)}::text[],
      ${entries.map((entry) => entry.count)}::integer[]
    ) WITH ORDINALITY AS t("cardId", "board", "count", "position")
    ON CONFLICT ("deckId", "cardId", "board") DO UPDATE
    SET "count" = LEAST("CardsOnDecks"."count" + EXCLUDED."count", ${MAX_DECK_COPIES}::integer),
        "updatedAt" = EXCLUDED."updatedAt"
  `;
}

export const deckImportExportProcedures = {
  // Reads a pasted deck list and matches each line to a card, without
  // changing anything. A mutation so the text goes in the request body.
  // Lines that couldn't be read or matched come back in `unmatched` with
  // the reason, in line order.
  previewImport: protectedProcedure
    .input(z.object({ deckId: z.string(), text: deckListText }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      const { parsed, result, boardOf } = await readDeckList(ctx.prisma, input.text, deck.format);

      const matched = result.matched.map(({ row, card, matchedBy, note }) => ({
        lineNumber: row.lineNumber,
        raw: row.raw,
        board: boardOf(row.lineNumber),
        count: row.quantity,
        matchedBy,
        note: note ?? null,
        card: {
          id: card.id,
          name: card.name,
          set: card.set,
          setName: card.set_name,
          collectorNumber: card.collector_number,
          image: smallImage(card),
          scryfallUri: card.scryfall_uri,
        },
      }));

      const unmatched = [
        ...parsed.errors.map(({ lineNumber, raw, message }) => ({ lineNumber, raw, reason: message })),
        ...result.unmatched.map(({ row, reason }) => ({ lineNumber: row.lineNumber, raw: row.raw, reason })),
      ].sort((a, b) => a.lineNumber - b.lineNumber);

      const totals: Record<DeckBoard, number> = { main: 0, side: 0, commander: 0 };
      for (const line of matched) totals[line.board] += line.count;

      return { format: parsed.format, matched, unmatched, totals };
    }),

  // Adds every line of a deck list that matches a card, in one transaction.
  // "add" puts the counts on top of what's there; "replace" empties the
  // deck first. Lines that don't match are left out, as the preview showed.
  applyImport: protectedProcedure
    .input(z.object({ deckId: z.string(), text: deckListText, mode: z.enum(["add", "replace"]).default("add") }))
    .mutation(async ({ ctx, input }) => {
      const deck = await verifyDeckOwnership(ctx.prisma, ctx.session.user.id, input.deckId);

      const { result, boardOf } = await readDeckList(ctx.prisma, input.text, deck.format);
      const entries = mergeDeckEntries(
        result.matched.map(({ row, card }) => ({ cardId: card.id, board: boardOf(row.lineNumber), count: row.quantity })),
      );

      if (entries.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nothing in that list matched a card, so there's nothing to import.",
        });
      }

      const writes = (db: Pick<Prisma.TransactionClient, "cardsOnDecks" | "deck" | "$executeRaw">) => [
        ...(input.mode === "replace" ? [db.cardsOnDecks.deleteMany({ where: { deckId: deck.id } })] : []),
        db.$executeRaw(deckImportUpsertSql(deck.id, entries)),
        // So the deck moves to the top of "recently changed".
        db.deck.update({ where: { id: deck.id }, data: { updatedAt: new Date() } }),
      ];
      if (isFeatureEnabled("copyTracking")) {
        // Your free copies go in with the list (issue 206, step 3).
        await changeDeck(ctx.prisma, ctx.session.user.id, deck, async (tx) => {
          // Prisma runs these one at a time, in order, inside a transaction.
          for (const write of writes(tx)) await write;
          return { result: null, added: entries };
        });
      } else {
        await ctx.prisma.$transaction(writes(ctx.prisma));
      }

      return {
        entries: entries.length,
        cards: entries.reduce((total, entry) => total + entry.count, 0),
      };
    }),

  // The deck as text: a plain list, MTG Arena's import, or a Moxfield-style
  // CSV. Entries whose card no longer exists are left out.
  exportList: protectedProcedure
    .input(z.object({ deckId: z.string(), format: z.enum(DECK_EXPORT_FORMATS).default("text") }))
    .query(async ({ ctx, input }) => {
      // Read only, so a deck shared with you (issue 176) exports too.
      const { deck } = await verifyDeckReadAccess(ctx.prisma, ctx.session.user.id, input.deckId);

      const entries = await ctx.prisma.cardsOnDecks.findMany({
        where: { deckId: deck.id },
        orderBy: [{ createdAt: "asc" }, { cardId: "asc" }],
      });

      const cards = entries.length === 0
        ? []
        : await ctx.prisma.card.findMany({
            where: { id: { in: Array.from(new Set(entries.map((entry) => entry.cardId))) } },
            select: { id: true, name: true, set: true, collector_number: true, layout: true },
          });
      const cardsById = new Map(cards.map((card) => [card.id, card]));

      const rows = entries.flatMap(({ cardId, count, board }) => {
        const card = cardsById.get(cardId);
        return card ? [{ count, board: parseBoard(board), card }] : [];
      });

      return exportDeck(rows, input.format);
    }),
};
