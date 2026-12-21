import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { env } from "~/env";
import { logTrpcError } from "~/server/api/logTrpcError";
import { appRouter } from "~/server/api/root";
import { createTRPCContext } from "~/server/api/trpc";

const handler = (req: Request) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: createTRPCContext,
    onError: ({ path, error, type, ctx }) => {
      if (env.NODE_ENV === "development") {
        console.error(
          `❌ tRPC failed on ${path ?? "<no-path>"}: ${error.message}`
        );
        return;
      }
      logTrpcError({ error, path, type, signedIn: Boolean(ctx?.session) });
    },
  });

export { handler as GET, handler as POST };
