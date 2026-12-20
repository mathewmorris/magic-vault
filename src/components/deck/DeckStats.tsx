"use client";

import { useMemo, useState, type ReactNode } from "react";
import { COLOR_SWATCH } from "~/components/collection/ui";
import { mutedText, panel, secondaryAction } from "~/components/home/styles";
import ManaSymbols from "~/components/ManaSymbols";
import Spinner from "~/components/Spinner";
import { COLOR_NAMES } from "~/utils/collectionView";
import { CARD_TYPE_GROUP_LABELS, CARD_TYPE_GROUPS } from "~/utils/deck/cardType";
import { FORMAT_LABELS, formatHasSideboard, isDeckFormat, type DeckProblem } from "~/utils/deck/checkDeck";
import {
  curveSummary,
  deckStats,
  MANA_COLORS,
  missingCost,
  type CurveBucket,
  type DeckStats as Stats,
  type DeckStatsCard,
} from "~/utils/deck/deckStats";
import { formatMissingList, type DeckOwnership } from "~/utils/deck/ownership";
import { formatUsd, unpricedLabel } from "~/utils/price";
import { useNeverShorter } from "~/utils/useNeverShorter";

export type { DeckStatsCard } from "~/utils/deck/deckStats";

const heading = `text-xs font-semibold uppercase tracking-wide ${mutedText}`;

function Stat({ label, value, notes = [] }: { label: string; value: string; notes?: string[] }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className={heading}>{label}</dt>
      <dd className="truncate text-2xl font-bold">{value}</dd>
      {notes.map((note) => (
        <dd key={note} className={`truncate text-xs ${mutedText}`} title={note}>
          {note}
        </dd>
      ))}
    </div>
  );
}

/** Bars for 0 through 7+, with the count on each bar. Read out as one sentence. */
function ManaCurve({ curve }: { curve: CurveBucket[] }) {
  const max = Math.max(1, ...curve.map((bucket) => bucket.count));
  return (
    <div className="flex flex-col gap-2">
      <h3 className={heading}>Mana curve</h3>
      <div role="img" aria-label={curveSummary(curve)} className="flex gap-2">
        <span className={`self-center text-xs [writing-mode:vertical-rl] rotate-180 ${mutedText}`}>Cards</span>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-36 items-end gap-1.5 border-b border-gray-300 dark:border-gray-700">
            {curve.map((bucket) => (
              <div key={bucket.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                {bucket.count > 0 && <span className="text-xs font-semibold tabular-nums">{bucket.count}</span>}
                <div
                  className="w-full rounded-t-md bg-pink-500 dark:bg-pink-400"
                  style={{ height: `calc((100% - 1.25rem) * ${bucket.count / max})`, minHeight: bucket.count > 0 ? 4 : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            {curve.map((bucket) => (
              <span key={bucket.label} className={`flex-1 text-center text-xs tabular-nums ${mutedText}`}>
                {bucket.label}
              </span>
            ))}
          </div>
          <span className={`mt-0.5 text-center text-xs ${mutedText}`}>Mana value</span>
        </div>
      </div>
    </div>
  );
}

/** Mana symbols in the costs as one split bar, and how many lands make each color. */
function ColorBreakdown({ stats }: { stats: Stats }) {
  const colors = MANA_COLORS.filter((color) => stats.pips[color] > 0 || stats.sources[color] > 0);
  const total = MANA_COLORS.reduce((sum, color) => sum + stats.pips[color], 0);
  if (colors.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className={heading}>Colors</h3>
      {total > 0 && (
        <div className="flex h-3 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800" aria-hidden>
          {MANA_COLORS.filter((color) => stats.pips[color] > 0).map((color) => (
            <div key={color} className={COLOR_SWATCH[color]} style={{ width: `${(stats.pips[color] / total) * 100}%` }} />
          ))}
        </div>
      )}
      <ul className="flex flex-col gap-1 text-sm">
        {colors.map((color) => (
          <li key={color} className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20 ${COLOR_SWATCH[color]}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{COLOR_NAMES[color]}</span>
            <span className={`tabular-nums ${mutedText}`}>
              {stats.pips[color]} {stats.pips[color] === 1 ? "symbol" : "symbols"}, {stats.sources[color]}{" "}
              {stats.sources[color] === 1 ? "land" : "lands"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TypeCounts({ stats }: { stats: Stats }) {
  const rows = CARD_TYPE_GROUPS.filter((group) => stats.types[group] > 0);
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className={heading}>Card types</h3>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {rows.map((group) => (
          <li key={group} className="flex items-baseline justify-between gap-2">
            <span className="truncate">{CARD_TYPE_GROUP_LABELS[group]}</span>
            <span className={`tabular-nums ${mutedText}`}>{stats.types[group]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The line under the card count about the sideboard, or the cards left outside a deck that has none. */
function sideboardNote(format: string, sideboardCards: number): string {
  if (sideboardCards === 0) return "No sideboard";
  return formatHasSideboard(format) ? `+${sideboardCards} in sideboard` : `+${sideboardCards} outside the deck`;
}

function formatLabel(format: string): string {
  return isDeckFormat(format) ? FORMAT_LABELS[format] : format;
}

/** Legal, or what to fix. The header can link to #deck-problems. */
function Legality({ format, problems }: { format: string; problems: DeckProblem[] }) {
  const label = formatLabel(format);
  return (
    <div id="deck-problems" className="flex scroll-mt-28 flex-col gap-2">
      <h3 className={heading}>Legality</h3>
      {problems.length === 0 ? (
        <p className="inline-flex items-center gap-2 self-start rounded-full bg-green-50 px-3 py-1.5 text-sm font-semibold text-green-800 dark:bg-green-950/60 dark:text-green-300">
          <span aria-hidden>✓</span> Legal in {label}
        </p>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="text-sm font-semibold">
            Not legal in {label} yet: {problems.length} {problems.length === 1 ? "thing" : "things"} to fix
          </p>
          <ul className="flex list-disc flex-col gap-1 break-words pl-5 text-sm">
            {problems.map((problem, index) => (
              // Problems have no id, and the list is rebuilt whole every render.
              <li key={`${problem.kind}-${index}`}>{problem.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

type CopyState = "idle" | "copied" | "failed";

function Ownership({
  cards,
  ownership,
  error,
  onRetry,
}: {
  cards: DeckStatsCard[];
  ownership: DeckOwnership | undefined;
  error: boolean;
  onRetry?: () => void;
}) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  // On a phone this sits above the card list, so covering the last missing card
  // (the list and its copy button go away) mustn't pull the cards up.
  const { ref, style } = useNeverShorter<HTMLDivElement>();
  const missingCards = useMemo(() => ownership?.cards.filter((card) => card.missing > 0) ?? [], [ownership]);
  const cost = useMemo(() => missingCost(missingCards, cards), [missingCards, cards]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatMissingList(missingCards));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  let body: ReactNode;
  if (error) {
    body = (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
        <span>Couldn&apos;t check your collections.</span>
        {onRetry && (
          <button type="button" className={`${secondaryAction} px-4 py-1.5 text-sm`} onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  } else if (!ownership) {
    body = <Spinner label="Checking your collections" />;
  } else if (ownership.totals.needed === 0) {
    body = <p className={`text-sm ${mutedText}`}>Add some cards and we&apos;ll check them against your collections.</p>;
  } else {
    const { owned, needed, missing } = ownership.totals;
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          You own <span className="font-semibold">{owned}</span> of {needed}
        </p>
        <div
          role="progressbar"
          aria-label="Cards you own"
          aria-valuemin={0}
          aria-valuemax={needed}
          aria-valuenow={owned}
          className="h-2.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800"
        >
          <div
            className={missing === 0 ? "h-full bg-green-500" : "h-full bg-pink-500 dark:bg-pink-400"}
            style={{ width: `${(owned / needed) * 100}%` }}
          />
        </div>
        {missing === 0 ? (
          <p className="text-sm font-semibold text-green-800 dark:text-green-300">You own every card in this deck. Go shuffle up.</p>
        ) : (
          <>
            <p className="text-sm">
              Missing {missing} {missing === 1 ? "card" : "cards"}.{" "}
              {cost.cents > 0 && <span className="font-semibold">About {formatUsd(cost.cents)} to finish it</span>}
              {cost.unpriced > 0 && <span className={mutedText}> ({unpricedLabel(cost.unpriced)})</span>}
            </p>
            <ul
              aria-label="Missing cards"
              className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm dark:border-gray-800"
            >
              {missingCards.map((card) => (
                <li key={card.key} className="truncate">
                  {card.missing} {card.name}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={`${secondaryAction} px-4 py-1.5 text-sm`} onClick={() => void copy()}>
                Copy missing list
              </button>
              {copyState === "copied" && (
                <span role="status" className="text-sm text-green-800 dark:text-green-300">
                  Copied. Paste it into your favorite store.
                </span>
              )}
              {copyState === "failed" && (
                <span role="alert" className="text-sm text-red-700 dark:text-red-400">
                  Couldn&apos;t copy. Select the list and copy it by hand.
                </span>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} style={style} className="flex flex-col gap-2">
      <h3 className={heading}>Ownership</h3>
      {body}
    </div>
  );
}

type DeckStatsProps = {
  cards: DeckStatsCard[];
  format: string;
  problems: DeckProblem[];
  ownership: DeckOwnership | undefined;
  ownershipError?: boolean;
  onRetryOwnership?: () => void;
};

const COLOR_WORDS: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };

/** What the deck is worth, how it curves, its colors, and whether it's legal and owned. */
export default function DeckStats({
  cards,
  format,
  problems,
  ownership,
  ownershipError = false,
  onRetryOwnership,
}: DeckStatsProps) {
  const stats = useMemo(() => deckStats(cards), [cards]);
  const identity = stats.colorIdentity;
  const identityWords = identity.length === 0 ? "Colorless" : identity.map((color) => COLOR_WORDS[color]).join(", ");

  const valueNotes = [
    stats.topCard ? `Priciest: ${stats.topCard.name} (${formatUsd(stats.topCard.cents)})` : "Scryfall prices, updated daily",
    ...(stats.unpriced > 0 ? [unpricedLabel(stats.unpriced)] : []),
  ];

  return (
    <section aria-label="Deck stats" className={`${panel} flex flex-col gap-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Deck stats</h2>
        {stats.totalCards > 0 && (
          <p className="inline-flex items-center gap-1.5 text-sm">
            <span className="sr-only">Color identity: {identityWords}</span>
            <span aria-hidden className="inline-flex items-center">
              <ManaSymbols cost={identity.length === 0 ? "{C}" : identity.map((color) => `{${color}}`).join("")} />
            </span>
          </p>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Value" value={formatUsd(stats.totalCents)} notes={valueNotes} />
        <Stat
          label="Cards"
          value={stats.totalCards.toLocaleString("en-US")}
          notes={[sideboardNote(format, stats.sideboardCards)]}
        />
        <Stat
          label="Avg mana value"
          value={stats.averageManaValue === null ? "None" : stats.averageManaValue.toFixed(2)}
          notes={["Lands not counted"]}
        />
        <Stat
          label="Lands"
          value={stats.lands.toLocaleString("en-US")}
          notes={stats.totalCards > 0 ? [`${Math.round((stats.lands / stats.totalCards) * 100)}% of the deck`] : []}
        />
      </dl>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <ManaCurve curve={stats.curve} />
        <div className="flex flex-col gap-5">
          <ColorBreakdown stats={stats} />
          <TypeCounts stats={stats} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 border-t border-purple-100 pt-5 dark:border-purple-900/70 sm:grid-cols-2">
        <Legality format={format} problems={problems} />
        <Ownership cards={cards} ownership={ownership} error={ownershipError} onRetry={onRetryOwnership} />
      </div>
    </section>
  );
}
