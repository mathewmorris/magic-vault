import { NextResponse, type NextRequest } from "next/server";

import {
  GATE_PATH,
  KEY_HEADER,
  KEY_PARAM,
  PASS_COOKIE,
  PASS_MAX_AGE_SECONDS,
  closedDoorHtml,
  isPreviewGateOn,
  isVercelSystemPath,
  keyOwner,
  parseAccessKeys,
  passFor,
  passOwner,
} from "~/server/previewGate/gate";
import { isProductionHost, isSameOriginPost } from "~/server/previewLogin/enabled";

/**
 * Closes Vercel previews to everyone not on PREVIEW_ACCESS_KEYS. Production
 * hosts, local dev and CI's fake previews pass straight through. See
 * src/server/previewGate/gate.ts.
 */
export async function middleware(req: NextRequest) {
  if (!isPreviewGateOn() || isProductionHost(req.nextUrl.hostname)) return NextResponse.next();
  // The Vercel toolbar (comments) needs these on previews.
  if (isVercelSystemPath(req.nextUrl.pathname)) return NextResponse.next();

  const keys = parseAccessKeys(process.env.PREVIEW_ACCESS_KEYS);

  // Automation sends its key on every request.
  if (keyOwner(req.headers.get(KEY_HEADER), keys)) return NextResponse.next();

  // A link with ?preview_key=... hands out a pass, then drops the key from the address.
  const linkKey = req.nextUrl.searchParams.get(KEY_PARAM);
  if (linkKey !== null) {
    const owner = keyOwner(linkKey, keys);
    if (!owner) return closedDoor(req, "That link didn't work. Ask Mat for a fresh one.");
    const clean = req.nextUrl.clone();
    clean.searchParams.delete(KEY_PARAM);
    return withPass(req, NextResponse.redirect(clean, 303), owner, keys);
  }

  // The closed-door page's form.
  if (req.nextUrl.pathname === GATE_PATH && req.method === "POST") {
    if (!isSameOriginPost(req)) return new NextResponse("Forbidden", { status: 403 });
    let typed: string | null = null;
    try {
      const value = (await req.formData()).get("key");
      typed = typeof value === "string" ? value.trim() : null;
    } catch {
      typed = null;
    }
    const owner = keyOwner(typed, keys);
    if (!owner) return closedDoor(req, "That key didn't work.");
    return withPass(req, NextResponse.redirect(new URL("/", req.url), 303), owner, keys);
  }

  if (await passOwner(req.cookies.get(PASS_COOKIE)?.value, keys)) return NextResponse.next();

  return closedDoor(req);
}

async function withPass(req: NextRequest, res: NextResponse, owner: string, keys: Map<string, string>) {
  const pass = await passFor(owner, keys);
  if (pass) {
    res.cookies.set(PASS_COOKIE, pass, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: req.nextUrl.protocol === "https:",
      maxAge: PASS_MAX_AGE_SECONDS,
    });
  }
  return res;
}

/** Pages get the closed-door page; anything else a bare 401. */
function closedDoor(req: NextRequest, message?: string) {
  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex" };
  const wantsPage = (req.headers.get("accept") ?? "").includes("text/html");
  if (!wantsPage) return new NextResponse("Closed", { status: 401, headers });
  return new NextResponse(closedDoorHtml(message), {
    status: 401,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
