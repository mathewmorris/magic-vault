import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { getServerAuthSession } from "~/server/auth";
import { CALLBACK_PATH } from "~/server/previewGate/gate";
import { TICKET_TTL_SECONDS, isIssuer, isPreviewHost, signTicket } from "~/server/previewGate/ticket";

// Reads the session and env on every request.
export const dynamic = "force-dynamic";

const notFound = () => new NextResponse("Not Found", { status: 404 });

/**
 * Production only. A preview's Sign in button lands here with ?to=<the
 * preview page>. Signs the visitor in as usual if needed, then sends them back
 * to that preview with a two-minute ticket naming their email. Whether they
 * get in is the preview's call (its PREVIEW_ALLOWED_EMAILS).
 */
export async function GET(req: Request) {
  if (!isIssuer()) return notFound();
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return notFound();

  const here = new URL(req.url);
  let to: URL;
  try {
    to = new URL(here.searchParams.get("to") ?? "");
  } catch {
    return new NextResponse("Bad link", { status: 400 });
  }
  const localCi = process.env.PREVIEW_PASS_ISSUER_LOCAL === "on" && to.protocol === "http:";
  if ((to.protocol !== "https:" && !localCi) || !isPreviewHost(to.host)) {
    return new NextResponse("Bad link", { status: 400 });
  }

  const session = await getServerAuthSession();
  const email = session?.user?.email?.toLowerCase();
  if (!session) {
    return NextResponse.redirect(
      new URL(`/api/auth/signin?callbackUrl=${encodeURIComponent(here.toString())}`, here),
      303,
    );
  }
  if (!email) return new NextResponse("This account has no email, so it can't be checked against the list.", { status: 403 });

  const ticket = await signTicket(
    { email, host: to.host, exp: Math.floor(Date.now() / 1000) + TICKET_TTL_SECONDS, jti: randomUUID() },
    secret,
  );
  const back = new URL(CALLBACK_PATH, to.origin);
  back.searchParams.set("ticket", ticket);
  back.searchParams.set("next", `${to.pathname}${to.search}`);
  return NextResponse.redirect(back, 303);
}
