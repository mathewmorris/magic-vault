import { createTRPCRouter } from "~/server/api/trpc";

import { collectionRouter } from "~/server/api/routers/collection";
import { cardRouter } from "~/server/api/routers/card";
import { deckRouter } from "~/server/api/routers/deck";
import { deckSynergyRouter } from "~/server/api/routers/deckSynergy";
import { scanRouter } from "~/server/api/routers/scan";
import { achievementRouter } from "~/server/api/routers/achievement";
import { judgeCallRouter } from "~/server/api/routers/judgeCall";
import { copiesRouter } from "~/server/api/routers/copies";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const appRouter = createTRPCRouter({
  collection: collectionRouter,
  card: cardRouter,
  deck: deckRouter,
  deckSynergy: deckSynergyRouter,
  scan: scanRouter,
  achievement: achievementRouter,
  judgeCall: judgeCallRouter,
  copies: copiesRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;
