import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { prisma } from "~/server/db";

/**
 * A Judge Call's screenshot, for the GitHub issue to show. Needs the random
 * key from the issue's link, so report ids alone don't open pictures.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const report = await prisma.judgeCall.findUnique({
    where: { id },
    select: { screenshot: true, screenshotKey: true },
  });

  const expected = report?.screenshotKey ?? "";
  const ok =
    !!report?.screenshot &&
    expected.length > 0 &&
    key.length === expected.length &&
    timingSafeEqual(Buffer.from(key), Buffer.from(expected));
  if (!ok) return new NextResponse("Not found", { status: 404 });

  const base64 = report.screenshot!.replace(/^data:image\/jpeg;base64,/, "");
  return new NextResponse(Buffer.from(base64, "base64"), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
