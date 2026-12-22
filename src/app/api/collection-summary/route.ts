import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { prisma } from "~/server/db";
import { isAuthorized, readConfig } from "~/server/collectionSummary/auth";
import { buildSummary, COMPARE_DAYS, daysBefore, type SummaryEntry } from "~/server/collectionSummary/summary";

// Reads its settings on every request, never at build time.
export const dynamic = "force-dynamic";

/**
 * An optional, read-only summary of one collection for a personal dashboard:
 * what it is worth and which cards moved in price. Off (404) until both
 * COLLECTION_SUMMARY_TOKEN and COLLECTION_SUMMARY_COLLECTION_ID are set. The
 * collection comes only from the environment, never from the request, and the
 * token only from the Authorization header. See docs/environment.md.
 */
const headers = { "Cache-Control": "no-store" };
const empty = (status: number) => new NextResponse(null, { status, headers });

type Row = {
  name: string;
  set_name: string | null;
  finish: string;
  count: number;
  nowUsd: number | null;
  nowFoil: number | null;
  nowEtched: number | null;
  thenUsd: number | null;
  thenFoil: number | null;
  thenEtched: number | null;
};

const pick = (finish: string, usd: number | null, foil: number | null, etched: number | null) =>
  finish === "foil" ? foil : finish === "etched" ? etched : finish === "nonfoil" ? usd : null;

export async function GET(req: Request) {
  const config = readConfig();
  if (!config) return empty(404);
  if (!isAuthorized(req.headers.get("authorization"), config.token)) return empty(401);

  // Query 1: the collection, ignoring soft-deleted ones.
  const collection = await prisma.collection.findFirst({
    where: { id: config.collectionId, deletedAt: null },
    select: { id: true },
  });
  if (!collection) return empty(404);

  // Query 2: its newest value snapshot.
  const snapshot = await prisma.collectionValueSnapshot.findFirst({
    where: { collectionId: collection.id },
    orderBy: { day: "desc" },
    select: { day: true, totalCents: true, cardCount: true },
  });
  if (!snapshot) return empty(404);

  // Query 3: the copies in the collection now, each with the newest price
  // row on or before each of the two days.
  const then = daysBefore(snapshot.day, COMPARE_DAYS);
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT k.name, k.set_name, e.finish, e.count,
           n.usd AS "nowUsd", n."usdFoil" AS "nowFoil", n."usdEtched" AS "nowEtched",
           t.usd AS "thenUsd", t."usdFoil" AS "thenFoil", t."usdEtched" AS "thenEtched"
    FROM "CardsOnCollections" e
    JOIN "Card" k ON k.id = e."cardId"
    LEFT JOIN LATERAL (
      SELECT h.usd, h."usdFoil", h."usdEtched" FROM "CardPriceHistory" h
      WHERE h."cardId" = e."cardId" AND h.day <= ${snapshot.day}::date
      ORDER BY h.day DESC LIMIT 1
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT h.usd, h."usdFoil", h."usdEtched" FROM "CardPriceHistory" h
      WHERE h."cardId" = e."cardId" AND h.day <= ${then}::date
      ORDER BY h.day DESC LIMIT 1
    ) t ON true
    WHERE e."collectionId" = ${collection.id}
  `);

  const entries: SummaryEntry[] = rows.map((row) => ({
    name: row.name,
    setName: row.set_name ?? "",
    finish: row.finish,
    count: Number(row.count),
    nowCents: pick(row.finish, row.nowUsd, row.nowFoil, row.nowEtched),
    thenCents: pick(row.finish, row.thenUsd, row.thenFoil, row.thenEtched),
  }));

  const summary = buildSummary({
    asOf: snapshot.day,
    totalCents: snapshot.totalCents,
    cardCount: snapshot.cardCount,
    entries,
  });
  return NextResponse.json(summary, { headers });
}
