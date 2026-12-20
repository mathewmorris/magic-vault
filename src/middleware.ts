import { NextResponse, type NextRequest } from "next/server";

import {
  KEY_HEADER,
  PASS_COOKIE,
  closedDoorHtml,
  isAutomation,
  isOpenPath,
  isPreviewGateOn,
  parseAllowlist,
  passOwner,
} from "~/server/previewGate/gate";
import { signInUrlFor } from "~/server/previewGate/signInUrl";
import { isProductionHost } from "~/server/previewLogin/enabled";

/**
 * Closes Vercel previews to everyone not on PREVIEW_ALLOWED_EMAILS. Production
 * hosts, local dev and CI's fake previews pass straight through. See
 * src/server/previewGate/gate.ts.
 */
export async function middleware(req: NextRequest) {
  if (!isPreviewGateOn() || isProductionHost(req.nextUrl.hostname)) return NextResponse.next();
  if (isOpenPath(req.nextUrl.pathname)) return NextResponse.next();
  if (isAutomation(req.headers.get(KEY_HEADER))) return NextResponse.next();

  const allowlist = parseAllowlist(process.env.PREVIEW_ALLOWED_EMAILS);
  if (await passOwner(req.cookies.get(PASS_COOKIE)?.value, process.env.NEXTAUTH_SECRET, allowlist)) {
    return NextResponse.next();
  }

  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex" };
  if (!(req.headers.get("accept") ?? "").includes("text/html")) {
    return new NextResponse("Closed", { status: 401, headers });
  }
  return new NextResponse(closedDoorHtml(signInUrlFor(req.nextUrl.toString())), {
    status: 401,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
