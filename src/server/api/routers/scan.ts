import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
  findNearestCards,
  findPrinting,
  findNamedCard,
  MAX_MATCH_LIMIT,
} from "~/server/recognition/matchEmbeddings";
import { prismaExecutor, prismaTransaction } from "~/server/recognition/prismaSql";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { type RunCardInfo } from "~/utils/scan/deckRun";
import { EMBED_MODEL } from "~/utils/recognition/model";
import { bestVariantIndex, topSimilarity } from "~/utils/recognition/variants";

/** The card fields the scanner shows for a match. */
export const scanCardSelect = {
  id: true,
  name: true,
  set: true,
  set_name: true,
  collector_number: true,
  lang: true,
  rarity: true,
  layout: true,
  image_uris: true,
  card_faces: true,
  // What the printing looks like, to check against the scanner's colour
  // cues (src/utils/recognition/colourCues.ts).
  border_color: true,
  frame: true,
  frame_effects: true,
  promo_types: true,
  finishes: true,
  // Against the copyright year on an older card's bottom line.
  released_at: true,
  // Today's types, against the printed type line's wording (printingCues.ts).
  type_line: true,
} satisfies Prisma.CardSelect;

export type ScanCard = Prisma.CardGetPayload<{ select: typeof scanCardSelect }>;

export type ScanMatch = { card: ScanCard; face: number; similarity: number };

export type ScanStatus = { enabled: boolean; modelId: string; indexed: number };

export type ScanMatchResult = {
  matches: ScanMatch[];
  printing: ScanCard | null;
  /**
   * Printings of the card whose name is closest to the name read, when one
   * was sent: how cards with no set code on the collector line (most from
   * before 2015) are found at all. Best guesses first (the number read, then
   * the language, then newest). See findNamedCard.
   */
  named?: ScanCard[];
  /**
   * How sure the name lookup is of its card: the read's trigram similarity to
   * that card's name, and to the next closest name (null when none came
   * close). A big gap means the read can't be another card.
   */
  namedMatch?: { similarity: number; next: number | null };
  /**
   * Only when `alternates` were sent: which embedding `matches` came from
   * (0 = `embedding`, i = `alternates[i - 1]`), and the best similarity each
   * embedding reached (null when it found nothing), in the same order.
   */
  variant?: number;
  variantSimilarities?: (number | null)[];
};

/** How many extra embeddings (other orientations of the same card) one match call takes. */
export const MAX_MATCH_ALTERNATES = 3;

function assertScanEnabled() {
  if (!isFeatureEnabled("aiScan")) {
    throw new TRPCError({ code: "NOT_FOUND", message: "AI scan is turned off" });
  }
}

/** How many card ids one runCards call takes. */
export const MAX_RUN_CARDS = 250;

/** Lengths a scanner problem report is cut to (see reportProblem). */
export const PROBLEM_LIMITS = { notice: 200, reason: 600, device: 300 } as const;

/** One line for the server logs: no newlines, cut to `max`. */
function logText(text: string | undefined, max: number): string | undefined {
  return text?.replace(/\s+/g, " ").trim().slice(0, max);
}

export const scanRouter = createTRPCRouter({
  /**
   * A scan that didn't land (missed, or not sure): write why to the server
   * logs, so a run of misses on someone's phone can be read back without
   * their device. The client sends one line (missReport.ts); nothing is
   * stored and nothing says who it was.
   */
  reportMiss: publicProcedure
    .input(z.object({ summary: z.string().max(4000), device: z.string().max(1000).optional() }))
    .mutation(({ input }) => {
      const line = { summary: logText(input.summary, 1500), device: logText(input.device, PROBLEM_LIMITS.device) };
      console.warn(`[scan-miss] ${JSON.stringify(line)}`);
      return { logged: true };
    }),

  /**
   * The scanner couldn't run on someone's device: write why to the server
   * logs (Vercel's runtime logs), since the reason otherwise only shows in
   * that browser's console. Nothing is stored and nothing says who it was.
   */
  reportProblem: publicProcedure
    .input(
      z.object({
        notice: z.string().max(1000),
        reason: z.string().max(4000).optional(),
        device: z.string().max(1000).optional(),
      }),
    )
    .mutation(({ input }) => {
      const line = {
        notice: logText(input.notice, PROBLEM_LIMITS.notice),
        reason: logText(input.reason, PROBLEM_LIMITS.reason),
        device: logText(input.device, PROBLEM_LIMITS.device),
      };
      console.warn(`[scan-problem] ${JSON.stringify(line)}`);
      return { logged: true };
    }),

  /** Whether AI scan is on, which model the server expects, and how many card faces it has indexed. */
  status: publicProcedure.query(async ({ ctx }): Promise<ScanStatus> => {
    const enabled = isFeatureEnabled("aiScan");
    const indexed = enabled
      ? await ctx.prisma.cardEmbedding.count({ where: { modelId: EMBED_MODEL.id } })
      : 0;
    return { enabled, modelId: EMBED_MODEL.id, indexed };
  }),

  /**
   * Cards whose image embeddings are closest to `embedding`, best first, plus
   * the exact printing when OCR read a set code and collector number.
   *
   * `alternates` are more embeddings of the same capture (the card turned
   * other ways, see src/utils/recognition/orientation.ts). Each one is
   * searched, and the matches of the one whose best match is most similar
   * come back, with its index as `variant` (ties go to `embedding`).
   */
  match: publicProcedure
    .meta({ description: "Match a card image embedding against the indexed card images." })
    .input(
      z.object({
        embedding: z.array(z.number().finite()).length(EMBED_MODEL.dims),
        alternates: z
          .array(z.array(z.number().finite()).length(EMBED_MODEL.dims))
          .max(MAX_MATCH_ALTERNATES)
          .optional(),
        modelId: z.string().min(1).max(200),
        limit: z.number().int().min(1).max(MAX_MATCH_LIMIT).default(20),
        /**
         * What OCR read. Set and number together look up that exact printing;
         * a name looks up that card's printings (`named`), the number and
         * language then sorting the likeliest first.
         */
        printing: z
          .object({
            set: z.string().trim().min(1).max(10).optional(),
            collectorNumber: z.string().trim().min(1).max(16).optional(),
            /** The name read off the title bar. */
            name: z.string().trim().min(1).max(200).optional(),
            lang: z.string().trim().min(1).max(8).optional(),
          })
          .optional(),
      }),
    )
    .query(async ({ ctx, input }): Promise<ScanMatchResult> => {
      assertScanEnabled();
      if (input.modelId !== EMBED_MODEL.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This scanner is out of date. Reload the page to get the current card model.",
        });
      }

      const exec = prismaExecutor(ctx.prisma);
      const embeddings = [input.embedding, ...(input.alternates ?? [])];
      const printingRead = input.printing;
      const [searches, printingRef, namedCard] = await Promise.all([
        Promise.all(
          embeddings.map((embedding) =>
            findNearestCards(
              exec,
              { embedding, modelId: EMBED_MODEL.id, limit: input.limit },
              { transaction: prismaTransaction(ctx.prisma) },
            ),
          ),
        ),
        printingRead?.set && printingRead.collectorNumber
          ? findPrinting(exec, { ...printingRead, set: printingRead.set, collectorNumber: printingRead.collectorNumber })
          : Promise.resolve(null),
        printingRead?.name
          ? findNamedCard(exec, {
              name: printingRead.name,
              collectorNumber: printingRead.collectorNumber,
              lang: printingRead.lang,
              set: printingRead.set,
            })
          : Promise.resolve(null),
      ]);
      const namedIds = namedCard === null ? (printingRead?.name ? [] : null) : namedCard.ids;
      const variantSimilarities = searches.map((rows) => topSimilarity(rows));
      const variant = bestVariantIndex(variantSimilarities);
      const nearest = searches[variant] ?? [];

      const ids = [
        ...new Set([...nearest.map((n) => n.cardId), ...(printingRef ? [printingRef.id] : []), ...(namedIds ?? [])]),
      ];
      const cards =
        ids.length > 0
          ? await ctx.prisma.card.findMany({ where: { id: { in: ids } }, select: scanCardSelect })
          : [];
      const byId = new Map(cards.map((card) => [card.id, card]));

      const matches: ScanMatch[] = [];
      for (const { cardId, face, similarity } of nearest) {
        const card = byId.get(cardId);
        if (card) matches.push({ card, face, similarity });
      }
      const printing = (printingRef && byId.get(printingRef.id)) ?? null;
      const found = namedIds
        ? {
            named: namedIds.flatMap((id) => byId.get(id) ?? []),
            ...(namedCard ? { namedMatch: { similarity: namedCard.similarity, next: namedCard.next } } : {}),
          }
        : {};
      return input.alternates
        ? { matches, printing, ...found, variant, variantSimilarities }
        : { matches, printing, ...found };
    }),

  /**
   * The fields a deck run's live stats read (src/utils/scan/deckRun.ts), for
   * the cards added so far. Ids not in the database are left out.
   */
  runCards: publicProcedure
    .meta({ description: "Load the card fields a deck run's stats need." })
    .input(z.object({ ids: z.string().array().max(MAX_RUN_CARDS) }))
    .query(async ({ ctx, input }): Promise<RunCardInfo[]> => {
      assertScanEnabled();
      const ids = [...new Set(input.ids)];
      if (ids.length === 0) return [];

      const cards = await ctx.prisma.card.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          name: true,
          mana_cost: true,
          cmc: true,
          type_line: true,
          colors: true,
          artist: true,
          rarity: true,
          finishes: true,
          frame_effects: true,
          promo_types: true,
          border_color: true,
          card_faces: true,
          price: { select: { prices: true } },
        },
      });
      return cards.map(({ price, ...card }) => ({ ...card, prices: price?.prices ?? null }));
    }),
});
