import { NextResponse } from "next/server";

import {
  PASS_COOKIE,
  PASS_MAX_AGE_SECONDS,
  closedDoorHtml,
  codeOwner,
  isPreviewGateOn,
  parsePasscodes,
  passFor,
} from "~/server/previewGate/gate";
import { isProductionHost, isSameOriginPost } from "~/server/previewLogin/enabled";

// Reads env on every request, never at build time.
export const dynamic = "force-dynamic";

/** A wrong code waits this long, to slow down guessing. */
const WRONG_CODE_DELAY_MS = 1000;

const notFound = () => new NextResponse("Not Found", { status: 404 });

const doorHeaders = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };

function isGatedHere(req: Request): boolean {
  return isPreviewGateOn() && !isProductionHost(new URL(req.url).hostname);
}

/** Visiting the door directly shows the door. */
export function GET(req: Request) {
  if (!isGatedHere(req)) return notFound();
  return new NextResponse(closedDoorHtml(), { status: 401, headers: doorHeaders });
}

/** The closed door's form: a right preview code gets a 30-day pass and the test-user picker. */
export async function POST(req: Request) {
  if (!isGatedHere(req)) return notFound();
  if (!isSameOriginPost(req)) return new NextResponse("Forbidden", { status: 403 });

  let code: string | null = null;
  try {
    const value = (await req.formData()).get("code");
    code = typeof value === "string" ? value.slice(0, 200) : null;
  } catch {
    code = null;
  }

  const owner = codeOwner(code, parsePasscodes(process.env.PREVIEW_PASSCODES));
  const secret = process.env.NEXTAUTH_SECRET;
  if (!owner || !secret) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_CODE_DELAY_MS));
    return new NextResponse(closedDoorHtml({ wrongCode: true }), { status: 401, headers: doorHeaders });
  }

  const url = new URL("/preview-login", req.url);
  const response = NextResponse.redirect(url, 303);
  response.cookies.set(PASS_COOKIE, await passFor(owner, secret), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: url.protocol === "https:",
    maxAge: PASS_MAX_AGE_SECONDS,
  });
  return response;
}
