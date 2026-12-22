import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { prisma } from "~/server/db";
import {
  PASS_COOKIE,
  PASS_MAX_AGE_SECONDS,
  VERIFY_PATH,
  closedDoorHtml,
  isPreviewGateOn,
  issuerOrigin,
  parseAllowlist,
  passFor,
} from "~/server/previewGate/gate";
import { signInUrlFor } from "~/server/previewGate/signInUrl";

export const dynamic = "force-dynamic";

type Verified = { ok: true; email: string; host: string; jti: string; exp: number };

function closed(req: Request, next: string, note: "not-listed" | "failed", email?: string) {
  const back = new URL(next, req.url).toString();
  return new NextResponse(closedDoorHtml(signInUrlFor(back), note, email), {
    status: 401,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

/** Only a path on this same site. */
function safeNext(raw: string | null): string {
  if (!raw?.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  return raw;
}

/**
 * Previews only. Production sent the visitor back with a ticket. Ask
 * production whether it's real, check it's for this preview and unused, check
 * the email is on the list, then hand out a 30-day pass.
 */
export async function GET(req: Request) {
  if (!isPreviewGateOn()) return new NextResponse("Not Found", { status: 404 });
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get("next"));
  const token = url.searchParams.get("ticket");
  const secret = process.env.NEXTAUTH_SECRET;
  if (!token || !secret) return closed(req, next, "failed");

  let verified: Verified | null = null;
  try {
    const res = await fetch(`${issuerOrigin()}${VERIFY_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ticket: token }),
      cache: "no-store",
    });
    if (res.ok) verified = (await res.json()) as Verified;
  } catch {
    verified = null;
  }
  if (!verified?.ok || verified.host.toLowerCase() !== url.host.toLowerCase()) return closed(req, next, "failed");

  // One use per ticket.
  try {
    await prisma.verificationToken.create({
      data: { identifier: "preview-pass", token: `preview-pass:${verified.jti}`, expires: new Date(verified.exp * 1000) },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return closed(req, next, "failed");
    throw error;
  }

  const email = verified.email.toLowerCase();
  if (!parseAllowlist(process.env.PREVIEW_ALLOWED_EMAILS).has(email)) return closed(req, next, "not-listed", email);

  // Straight to the test-user picker: the door only checks who you are, then
  // you play as Nova, Casey, Dana or Vic like always.
  const response = NextResponse.redirect(new URL("/preview-login", req.url), 303);
  response.cookies.set(PASS_COOKIE, await passFor(email, secret), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: url.protocol === "https:",
    maxAge: PASS_MAX_AGE_SECONDS,
  });
  return response;
}
