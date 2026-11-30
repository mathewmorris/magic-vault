"use client";

import { api } from "~/utils/api";
import { formatLongDay } from "~/utils/chart";
import { todayUtc, withToday } from "~/utils/price";
import PriceChart, { SERIES_COLORS } from "./PriceChart";

/** Under this many days, the chart says when the history started. */
const SHORT_HISTORY = 14;

/**
 * A collection's value over time: one point per night the price snapshot
 * ran, plus today's live total so there's always something to show.
 */
export default function CollectionValueChart({
  collectionId,
  totalCents,
}: {
  collectionId: string;
  /** The live total the page shows now, in cents. */
  totalCents: number;
}) {
  const history = api.collection.valueHistory.useQuery({ collectionId }, { staleTime: 5 * 60 * 1000 });
  if (!history.data) return null;

  const today = todayUtc();
  const stored = history.data.filter((row) => row.day !== today).map((row) => ({ day: row.day, cents: row.totalCents }));
  const points = withToday(stored, totalCents, today);
  const first = history.data[0]?.day ?? today;
  const note =
    points.length < SHORT_HISTORY
      ? first >= today
        ? "Value history starts today. A point gets added each night."
        : `Value history started ${formatLongDay(first)}. A point gets added each night.`
      : undefined;

  return (
    <div className="flex max-w-2xl flex-col gap-2">
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Value over time</h3>
      <PriceChart
        title="Collection value over time"
        series={[{ key: "value", label: "Value", color: SERIES_COLORS[0], points }]}
        note={note}
      />
    </div>
  );
}
