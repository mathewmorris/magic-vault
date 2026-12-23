import { NextResponse } from "next/server";

import { currentBuildId } from "~/utils/buildId";

// Always answered by whichever deploy is live right now, never cached, so a
// page from an older deploy can tell a new one is out (issue 133).
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ id: currentBuildId() }, { headers: { "cache-control": "no-store" } });
}
