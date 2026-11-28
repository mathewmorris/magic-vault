import { type ReactNode } from "react";
import { mutedText, panel } from "~/components/home/styles";
import {
  COLOR_FILTERS,
  COLOR_NAMES,
  RARITIES,
  RARITY_LABELS,
  type CollectionStats as Stats,
} from "~/utils/collectionView";
import { formatUsd, unpricedLabel } from "~/utils/price";
import { COLOR_SWATCH, RARITY_DOT } from "./ui";

function Stat({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>{label}</dt>
      <dd className="truncate text-2xl font-bold">{value}</dd>
      {note && <dd className={`truncate text-xs ${mutedText}`}>{note}</dd>}
    </div>
  );
}

/** One bar split by how many copies of each color there are, with a legend. */
function ColorBreakdown({ stats }: { stats: Stats }) {
  // M is shown in the legend but left out of the bar: a multicolor card
  // already counts toward each of its colors there.
  const parts = COLOR_FILTERS.filter((color) => color !== "M" && stats.colors[color] > 0);
  const total = parts.reduce((sum, color) => sum + stats.colors[color], 0);
  if (total === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Colors</h3>
      <div className="flex h-3 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800" aria-hidden>
        {parts.map((color) => (
          <div
            key={color}
            className={COLOR_SWATCH[color]}
            style={{ width: `${(stats.colors[color] / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {COLOR_FILTERS.filter((color) => stats.colors[color] > 0).map((color) => (
          <li key={color} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} aria-hidden />
            {COLOR_NAMES[color]} <span className={mutedText}>{stats.colors[color]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RarityBreakdown({ stats }: { stats: Stats }) {
  const rows = RARITIES.filter((rarity) => (stats.rarities[rarity] ?? 0) > 0);
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Rarity</h3>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {rows.map((rarity) => (
          <li key={rarity} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${RARITY_DOT[rarity]}`} aria-hidden />
            {RARITY_LABELS[rarity]} <span className={mutedText}>{stats.rarities[rarity]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type CollectionStatsProps = {
  stats: Stats;
  /**
   * Room for a value-over-time chart. Shown under the numbers when given;
   * the page passes nothing until daily price snapshots exist.
   */
  chart?: ReactNode;
};

/** What the collection is worth and what's in it, at a glance. */
export default function CollectionStats({ stats, chart }: CollectionStatsProps) {
  return (
    <section aria-label="Collection stats" className={`${panel} flex flex-col gap-5`}>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat
          label="Value"
          value={formatUsd(stats.totalCents)}
          note={stats.unpriced > 0 ? unpricedLabel(stats.unpriced) : "Scryfall prices, updated daily"}
        />
        <Stat label="Cards" value={stats.cards.toLocaleString("en-US")} note={`${stats.distinct.toLocaleString("en-US")} ${stats.distinct === 1 ? "entry" : "entries"}`} />
        <Stat label="Foils" value={stats.foils.toLocaleString("en-US")} note="foil and etched copies" />
        <Stat
          label="Top card"
          value={stats.topCard ? formatUsd(stats.topCard.cents) : "None"}
          note={stats.topCard?.name}
        />
      </dl>
      {chart && <div data-slot="value-chart">{chart}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <ColorBreakdown stats={stats} />
        <RarityBreakdown stats={stats} />
      </div>
    </section>
  );
}
