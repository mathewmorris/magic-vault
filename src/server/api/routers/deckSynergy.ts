/**
 * Combos and synergy picks for a deck page (issue 160): the combos the deck
 * already has and the ones a card away, from Commander Spellbook, and the
 * cards that go well with its commander, from EDHREC. Each card that's in
 * our card table comes back with its id and picture so the page can show it
 * and add it.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { verifyDeckReadAccess } from "~/server/api/util";
import { usesEdhrecStandIn } from "~/server/edhrec/standIn";
import { nameKeys, type DeckCombo, type SynergyPick } from "~/server/synergy/parse";
import { edhrecPageUrl, findCombos, findSynergyPicks } from "~/server/synergy/sources";
import { normalImageUrl } from "~/utils/cardImage";
import { parseBoard } from "~/utils/deck/checkDeck";

/** Formats EDHREC builds pages for. */
const EDHREC_FORMATS = new Set(["commander"]);

type CardRow = { id: string; name: string; image_uris: unknown; card_faces: unknown; type_line: string | null };

/** A card the page can show and add. */
export type SynergyCard = { id: string; name: string; image: string | null; typeLine: string | null };

export type DeckSynergy = {
  /** Null when Commander Spellbook couldn't be reached. */
  combos: { inDeck: DeckCombo[]; oneAway: DeckCombo[] } | null;
  /** Null when EDHREC couldn't be reached; empty when there's nothing to pick. */
  picks: SynergyPick[] | null;
  /** Why there are no picks to look for: no commander yet, or a format EDHREC doesn't cover. */
  picksSkipped: "no-commander" | "format" | null;
  /** The commander(s) the picks are for. */
  commanders: string[];
  /** The commander's EDHREC page, for the credit link. */
  edhrecUrl: string | null;
  /** The picks are made up, not EDHREC's (previews only). */
  picksAreTestData: boolean;
  /** Cards named in combos and picks that are in our card table, by lower-case name. */
  cards: Record<string, SynergyCard>;
};

export const deckSynergyRouter = createTRPCRouter({
  forDeck: protectedProcedure
    // `list` is only a cache key: the page sends a short fingerprint of the
    // deck's cards so adding one asks again.
    .input(z.object({ deckId: z.string(), list: z.string().max(100).optional() }))
    .query(async ({ ctx, input }): Promise<DeckSynergy> => {
      // Read only, so a deck shared with you (issue 176) works too.
      const { deck } = await verifyDeckReadAccess(ctx.prisma, ctx.session.user.id, input.deckId);
      const entries = await ctx.prisma.cardsOnDecks.findMany({
        where: { deckId: deck.id },
        select: { cardId: true, board: true },
      });
      const deckCards = entries.length === 0
        ? []
        : await ctx.prisma.card.findMany({
            where: { id: { in: [...new Set(entries.map((entry) => entry.cardId))] } },
            select: { id: true, name: true },
          });
      const nameById = new Map(deckCards.map((card) => [card.id, card.name]));
      const commanders: string[] = [];
      const main: string[] = [];
      for (const { cardId, board } of entries) {
        const name = nameById.get(cardId);
        if (!name) continue;
        const where = parseBoard(board);
        // The sideboard is a maybe pile; its cards aren't part of the deck's combos.
        if (where === "commander") commanders.push(name);
        else if (where === "main") main.push(name);
      }
      const uniqueCommanders = [...new Set(commanders)];

      const picksSkipped = !EDHREC_FORMATS.has(deck.format)
        ? ("format" as const)
        : uniqueCommanders.length === 0
          ? ("no-commander" as const)
          : null;

      const standIn = usesEdhrecStandIn(ctx.host);
      const [combos, picks] = await Promise.all([
        findCombos({ format: deck.format, commanders: uniqueCommanders, main }),
        picksSkipped ? Promise.resolve([] as SynergyPick[]) : findSynergyPicks(uniqueCommanders, [...commanders, ...main], { standIn }),
      ]);

      // Pictures and ids for every card the panel names.
      const named = new Set<string>();
      for (const combo of [...(combos?.inDeck ?? []), ...(combos?.oneAway ?? [])]) combo.cards.forEach((n) => named.add(n));
      for (const pick of picks ?? []) named.add(pick.name);
      const lookups = [...named].flatMap((name) => [name, name.split(" // ")[0]!]);
      // One printing per name: English, with a picture, newest first.
      const rows = lookups.length === 0
        ? []
        : await ctx.prisma.$queryRaw<CardRow[]>(Prisma.sql`
            SELECT DISTINCT ON (name) id, name, image_uris, card_faces, type_line
            FROM "Card"
            WHERE name IN (${Prisma.join([...new Set(lookups)])})
              AND (lang = 'en' OR lang IS NULL)
            ORDER BY name, (image_uris IS NULL AND card_faces IS NULL), released_at DESC NULLS LAST, id
          `);
      const cards: Record<string, SynergyCard> = {};
      for (const row of rows) {
        const card: SynergyCard = { id: row.id, name: row.name, image: normalImageUrl(row), typeLine: row.type_line };
        for (const key of nameKeys(row.name)) {
          // A whole name beats a front-face match for the same key.
          if (!cards[key] || row.name.toLowerCase() === key) cards[key] = card;
        }
      }

      return {
        combos,
        picks,
        picksSkipped,
        commanders: uniqueCommanders,
        edhrecUrl: picksSkipped ? null : edhrecPageUrl(uniqueCommanders),
        picksAreTestData: standIn && !picksSkipped,
        cards,
      };
    }),
});
