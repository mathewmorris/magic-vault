import { NextResponse, type NextRequest } from "next/server";

import {
  KEY_COOKIE,
  KEY_HEADER,
  PASS_COOKIE,
  closedDoorHtml,
  isAutomation,
  isOpenPath,
  isPreviewGateOn,
  parsePasscodes,
  passOwner,
} from "~/server/previewGate/gate";
import { isProductionHost } from "~/server/previewLogin/enabled";

/**
 * Closes Vercel previews to everyone without a preview code. Production
 * hosts, local dev and CI's fake previews pass straight through. See
 * src/server/previewGate/gate.ts.
 */
export async function middleware(req: NextRequest) {
  if (!isPreviewGateOn() || isProductionHost(req.nextUrl.hostname)) return NextResponse.next();
  if (isOpenPath(req.nextUrl.pathname)) return NextResponse.next();
  if (isAutomation(req.headers.get(KEY_HEADER) ?? req.cookies.get(KEY_COOKIE)?.value)) return NextResponse.next();

  const names = new Set(parsePasscodes(process.env.PREVIEW_PASSCODES).keys());
  if (await passOwner(req.cookies.get(PASS_COOKIE)?.value, process.env.NEXTAUTH_SECRET, names)) {
    return NextResponse.next();
  }

  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex" };
  if (!(req.headers.get("accept") ?? "").includes("text/html")) {
    return new NextResponse("Closed", { status: 401, headers });
  }
  return new NextResponse(closedDoorHtml(), {
    status: 401,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
