"use client";

/**
 * The deck run as it was before deck run v2, kept as is for while the
 * deckRunV2 flag is off (production, until the owner turns it on). Delete
 * this file once v2 is on everywhere; ./DeckRun is the new one.
 *
 * Deck run: scan a whole deck against the clock (issue 124). Start it, scan
 * card after card, and it keeps time and pace and adds up the value as you
 * go. Sure scans add themselves (even with "Auto add when sure" off); a card
 * the scanner isn't sure about goes into a "check later" pile instead of
 * stopping you, and you sort the pile out at the end. The end screen adds
 * the mana pips, curve and artists.
 *
 * AiScanner owns the run (it decides what goes in the pile); this is the
 * panel. The numbers come from ~/utils/scan/deckRun.
 */

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import Button from "~/components/Button";
import { api } from "~/utils/api";
import { formatUsd } from "~/utils/price";
import {
  DECK_RUN_GOAL_MS,
  DECK_RUN_TARGET,
  deckRunStats,
  formatDuration,
  type DeckRunStats,
  type Pips,
  type RunAdd,
  type RunCardInfo,
} from "~/utils/scan/deckRun";
import type { MatchOption } from "./ScanMatches";

/** A card the scanner wasn't sure about, kept with what it might be. */
type CheckLaterItem = {
  /** The scan it came from. */
  id: number;
  /** The name read off the card, if any. */
  ocrName: string | null;
  /** Best guesses first. */
  options: MatchOption[];
};

export type DeckRunV1State = {
  phase: "running" | "done";
  startedAt: number;
  /** When Finish was pressed. */
  endedAt: number | null;
  /** Each copy added since the start (Undo takes the last one off). */
  adds: RunAdd[];
  checkLater: CheckLaterItem[];
};

/** How many guesses each "check later" card offers. */
const CHECK_LATER_OPTIONS = 4;

const PIP_COLOURS: { key: keyof Pips; label: string }[] = [
  { key: "W", label: "White" },
  { key: "U", label: "Blue" },
  { key: "B", label: "Black" },
  { key: "R", label: "Red" },
  { key: "G", label: "Green" },
];

const CURVE_LABELS = ["0", "1", "2", "3", "4", "5", "6+"];

type Props = {
  run: DeckRunV1State | null;
  /** Cards can be added (signed in, with a collection). */
  canAdd: boolean;
  collectionName: string | null;
  onStart: () => void;
  onFinish: () => void;
  /** Close the end screen. */
  onClose: () => void;
  onPick: (itemId: number, option: MatchOption) => void;
  onSkip: (itemId: number) => void;
};

export default function DeckRunV1({ run, canAdd, collectionName, onStart, onFinish, onClose, onPick, onSkip }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const running = run?.phase === "running";

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const ids = useMemo(() => [...new Set(run?.adds.map((add) => add.cardId) ?? [])], [run?.adds]);
  const cardsQuery = api.scan.runCards.useQuery(
    { ids },
    { enabled: run !== null && ids.length > 0, keepPreviousData: true, staleTime: Infinity },
  );
  const cards = useMemo(
    () => new Map<string, RunCardInfo>((cardsQuery.data ?? []).map((card) => [card.id, card])),
    [cardsQuery.data],
  );

  if (!run) {
    return (
      <section
        aria-label="Deck run"
        data-testid="deck-run"
        className="flex flex-col gap-2 rounded-lg border border-gray-700 p-4 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Deck run</h2>
            <p className="text-gray-400">
              Scan a whole deck against the clock. Sure cards add themselves; anything it isn&apos;t sure
              about goes in a check later pile so you keep going.
            </p>
          </div>
          <Button type="button" onClick={onStart} disabled={!canAdd}>
            Start deck run
          </Button>
        </div>
        {!canAdd && <p className="text-gray-400">Sign in to start a deck run.</p>}
      </section>
    );
  }

  const stats = deckRunStats(run.adds, cards, run.startedAt, run.endedAt ?? now);

  if (running) {
    return (
      <section
        aria-label="Deck run"
        data-testid="deck-run"
        className="flex flex-col gap-3 rounded-lg border border-green-700 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Deck run{collectionName ? ` into ${collectionName}` : ""}</h2>
          <Button type="button" onClick={onFinish}>
            Finish
          </Button>
        </div>
        <LiveNumbers stats={stats} checkLater={run.checkLater.length} />
      </section>
    );
  }

  return (
    <section
      aria-label="Deck run"
      data-testid="deck-run"
      className="flex flex-col gap-4 rounded-lg border border-gray-700 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold" data-testid="deck-run-summary">
          {stats.cards} {stats.cards === 1 ? "card" : "cards"} in {formatDuration(stats.elapsedMs)}
          {stats.cards >= DECK_RUN_TARGET && stats.elapsedMs <= DECK_RUN_GOAL_MS ? ", under 5 minutes!" : ""}
        </h2>
        <Button type="button" onClick={onClose}>
          Done
        </Button>
      </div>
      <LiveNumbers stats={stats} checkLater={run.checkLater.length} finished />
      <EndNumbers stats={stats} />
      {run.checkLater.length > 0 && (
        <CheckLater items={run.checkLater} canAdd={canAdd} collectionName={collectionName} onPick={onPick} onSkip={onSkip} />
      )}
    </section>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-gray-400">{label}</span>
      <span className="text-lg font-semibold tabular-nums" data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

function LiveNumbers({
  stats,
  checkLater,
  finished = false,
}: {
  stats: DeckRunStats;
  checkLater: number;
  finished?: boolean;
}) {
  let pace = "...";
  if (stats.perMinute !== null) {
    pace = `${stats.perMinute.toFixed(1)} a minute`;
  }
  let projection: string | null = null;
  if (!finished && stats.projectedMs !== null) {
    projection = `${DECK_RUN_TARGET} cards in ${formatDuration(stats.projectedMs)} at this pace`;
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Stat label="Time" value={formatDuration(stats.elapsedMs)} testId="deck-run-timer" />
        <Stat label="Cards" value={`${stats.cards} of ${DECK_RUN_TARGET}`} testId="deck-run-count" />
        <Stat label="Pace" value={pace} testId="deck-run-pace" />
        <Stat
          label={stats.unpriced > 0 ? `Value (${stats.unpriced} without a price)` : "Value"}
          value={formatUsd(stats.valueCents)}
          testId="deck-run-value"
        />
        <Stat label="Check later" value={String(checkLater)} testId="deck-run-check-later" />
      </div>
      {projection && (
        <p
          className={`text-sm ${stats.onPace ? "text-green-400" : "text-yellow-800 dark:text-yellow-300"}`}
          data-testid="deck-run-projection"
        >
          {projection}
          {stats.onPace === true ? ", on pace for 5 minutes" : stats.onPace === false ? ", behind 5 minutes" : ""}
        </p>
      )}
    </div>
  );
}

function EndNumbers({ stats }: { stats: DeckRunStats }) {
  const pips = PIP_COLOURS.filter(({ key }) => stats.pips[key] > 0);
  const tallest = Math.max(1, ...stats.curve);
  const artists = stats.artists.slice(0, 3);
  return (
    <div className="flex flex-col gap-3 text-sm" data-testid="deck-run-end">
      {stats.priciest && (
        <p>
          Priciest: <span className="font-semibold">{stats.priciest.name}</span> at {formatUsd(stats.priciest.cents)}
        </p>
      )}
      {pips.length > 0 && (
        <p data-testid="deck-run-pips">
          Pips:{" "}
          {pips.map(({ key, label }, i) => (
            <span key={key}>
              {i > 0 ? ", " : ""}
              {stats.pips[key]} {label.toLowerCase()}
            </span>
          ))}
        </p>
      )}
      {stats.curve.some((count) => count > 0) && (
        <div className="flex flex-col gap-1">
          <span>Mana curve</span>
          <div className="flex h-20 items-end gap-1" data-testid="deck-run-curve">
            {stats.curve.map((count, i) => (
              <div key={CURVE_LABELS[i]} className="flex w-8 flex-col items-center justify-end gap-1">
                <span className="text-xs tabular-nums text-gray-400">{count}</span>
                <div className="w-full rounded-t bg-green-600" style={{ height: `${(count / tallest) * 48}px` }} />
                <span className="text-xs text-gray-400">{CURVE_LABELS[i]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {artists.length > 0 && (
        <p data-testid="deck-run-artists">
          Artists: {stats.artists.length} in all. Most cards: {artists.map((a) => `${a.name} (${a.count})`).join(", ")}
        </p>
      )}
      {stats.specialArt > 0 && (
        <p>
          {stats.specialArt} with special art (borderless, showcase, extended or full art)
        </p>
      )}
    </div>
  );
}

function CheckLater({
  items,
  canAdd,
  collectionName,
  onPick,
  onSkip,
}: {
  items: CheckLaterItem[];
  canAdd: boolean;
  collectionName: string | null;
  onPick: (itemId: number, option: MatchOption) => void;
  onSkip: (itemId: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="deck-run-pile">
      <h3 className="font-semibold">
        Check later: {items.length} {items.length === 1 ? "card" : "cards"}
      </h3>
      <p className="text-sm text-gray-400">
        Tap the right printing to add it{collectionName ? ` to ${collectionName}` : ""}, or skip it.
      </p>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{item.ocrName ? `Read as "${item.ocrName}"` : "Couldn't read the name"}</span>
              <Button type="button" onClick={() => onSkip(item.id)}>
                Skip
              </Button>
            </div>
            <OptionPicks options={item.options} disabled={!canAdd} onPick={(option) => onPick(item.id, option)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Up to CHECK_LATER_OPTIONS guesses as buttons with the card's picture, to
 * tap the right printing. Also used by snap mode's queue.
 */
function OptionPicks({
  options,
  disabled = false,
  onPick,
}: {
  options: MatchOption[];
  disabled?: boolean;
  onPick: (option: MatchOption) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.slice(0, CHECK_LATER_OPTIONS).map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={disabled}
          onClick={() => onPick(option)}
          className="flex w-28 flex-col items-center gap-1 rounded border border-gray-700 p-1 text-xs hover:border-green-500"
        >
          {option.imageUrl && (
            <Image
              src={option.imageUrl}
              alt=""
              width={100}
              height={140}
              unoptimized
              className="h-auto w-full rounded"
            />
          )}
          <span>{option.name}</span>
          {option.detail && <span className="text-gray-400">{option.detail}</span>}
        </button>
      ))}
    </div>
  );
}
