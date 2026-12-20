import { NextResponse } from "next/server";

import { isIssuer, readTicket } from "~/server/previewGate/ticket";

export const dynamic = "force-dynamic";

/**
 * Production only. A preview asks whether a ticket is real. Answers with the
 * ticket's email, host and id, or 400. Holds nothing and changes nothing.
 */
export async function POST(req: Request) {
  if (!isIssuer()) return new NextResponse("Not Found", { status: 404 });
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return new NextResponse("Not Found", { status: 404 });

  let token: unknown;
  try {
    token = ((await req.json()) as { ticket?: unknown }).ticket;
  } catch {
    token = undefined;
  }
  if (typeof token !== "string" || token.length > 4096) return NextResponse.json({ ok: false }, { status: 400 });

  const ticket = await readTicket(token, secret);
  if (!ticket) return NextResponse.json({ ok: false }, { status: 400 });
  return NextResponse.json({ ok: true, email: ticket.email, host: ticket.host, jti: ticket.jti, exp: ticket.exp });
}
