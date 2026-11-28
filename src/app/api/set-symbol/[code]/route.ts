import { NextResponse } from "next/server";

import { fetchSetSymbol } from "~/server/scryfall/setSymbol";

/** A set's symbol (SVG) for the AI scanner. See src/server/scryfall/setSymbol.ts. */
export async function GET(_req: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const result = await fetchSetSymbol(code);
  if (result.status !== "ok") {
    return new NextResponse(result.status === "not-found" ? "Not Found" : "Scryfall didn't answer", {
      status: result.status === "not-found" ? 404 : 502,
      headers: { "Cache-Control": result.status === "not-found" ? "public, max-age=3600" : "no-store" },
    });
  }
  return new NextResponse(result.svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=2592000",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
