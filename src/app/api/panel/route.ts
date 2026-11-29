/**
 * The API explorer is for local dev only; everywhere else it's a 404.
 * trpc-panel reads its bundle from disk when it loads, and that file isn't
 * shipped to Vercel, so it's imported only inside the dev branch.
 */
export async function GET() {
  if (process.env.NODE_ENV !== "development") return new Response("Not Found", { status: 404 });

  const [{ renderTrpcPanel }, { appRouter }] = await Promise.all([
    import("trpc-panel"),
    import("~/server/api/root"),
  ]);
  const html = renderTrpcPanel(appRouter, {
    url: "http://localhost:3000/api/trpc",
    transformer: "superjson",
  });

  return new Response(html, {
    headers: { "content-type": "text/html" },
  });
}
