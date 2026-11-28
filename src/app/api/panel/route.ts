import { renderTrpcPanel } from "trpc-panel";

import { appRouter } from "~/server/api/root";

/** The API explorer is for local dev only; everywhere else it's a 404. */
export function GET() {
  if (process.env.NODE_ENV !== "development") return new Response("Not Found", { status: 404 });

  const html = renderTrpcPanel(appRouter, {
    url: "http://localhost:3000/api/trpc",
    transformer: "superjson",
  });

  return new Response(html, {
    headers: { "content-type": "text/html" },
  });
}
