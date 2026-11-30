"use client";

/**
 * Snap mode's list (see AiScanner): every card snapped, newest first, with
 * the picture that was taken, so you can check what went in. Added cards
 * say what they were added as (Undo on the last one), cards it wasn't sure
 * about offer their best guesses to tap, and ones it couldn't make out say
 * to put the card back down or find it by hand.
 *
 * Each one also shows what the scanner did with it, step by step ("What it
 * did"), and the ones it didn't add can be tried again from the kept frame,
 * marked to rescan later, or dismissed. The metrics line sums up the run.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import Button from "~/components/Button";
import { averageSnapMs, formatSnapSummary, snapMetrics, snapSummary, type SnapItem } from "~/utils/scan/snapQueue";
import type { StepName } from "~/utils/recognition/browser/useCardRecognizer";
import type { TraceStep } from "~/utils/scan/snapTrace";
import { OptionPicks } from "./DeckRun";
import type { MatchOption } from "./ScanMatches";

type Props = {
  items: SnapItem[];
  collectionName: string | null;
  canAdd: boolean;
  /** The item Undo shows on (its copy is the last one added), or null. */
  undoId: number | null;
  /** Adding or taking out is under way: hold the buttons. */
  busy: boolean;
  onPick: (itemId: number, option: MatchOption) => void;
  onUndo: (itemId: number) => void;
  onClear: () => void;
  /** Take it off the list (a blank or junk snap). */
  onDismiss?: (itemId: number) => void;
  /** Work it out again from the kept frame. */
  onRetry?: (itemId: number) => void;
  /** Mark it to rescan later, or take the mark off. */
  onLater?: (itemId: number, later: boolean) => void;
  /** Show the dev numbers: each snap's steps and where the time goes. */
  debug?: boolean;
};

const STATUS_LABEL: Record<SnapItem["status"], string> = {
  queued: "Waiting its turn",
  identifying: "Working out which card...",
  added: "Added",
  unsure: "Not sure, pick one",
  missed: "Couldn't make it out",
};

function searchHref(name: string | null | undefined): string {
  return name ? `/search?q=${encodeURIComponent(name)}` : "/search";
}

export default function SnapQueue({
  items,
  collectionName,
  canAdd,
  undoId,
  busy,
  onPick,
  onUndo,
  onClear,
  onDismiss,
  onRetry,
  onLater,
  debug = false,
}: Props) {
  const summary = snapSummary(items);
  const newestFirst = [...items].reverse();
  return (
    <section
      aria-label="Snapped cards"
      data-testid="snap-queue"
      className="flex flex-col gap-3 rounded-lg border border-gray-700 p-4 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          Snapped{collectionName ? ` into ${collectionName}` : ""}
        </h2>
        {items.length > summary.working && (
          <Button type="button" onClick={onClear} disabled={busy}>
            Clear done
          </Button>
        )}
      </div>
      <p data-testid="snap-summary" className="text-gray-400">
        {formatSnapSummary(summary)}
      </p>
      <SnapPace items={items} working={summary.working} />
      <SnapMetricsLine items={items} debug={debug} />
      {items.length === 0 ? (
        <p className="text-gray-400">Put a card down. Once the picture is good it snaps it and you can go to the next.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {newestFirst.map((item) => (
            <li
              key={item.id}
              data-testid="snap-item"
              data-status={item.status}
              data-later={item.later ? "true" : undefined}
              className="flex gap-3 border-t border-gray-700 pt-3"
            >
              {item.thumb ? (
                // A data URL from our own canvas, so next/image adds nothing here.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.thumb} alt="The card as snapped" className="h-24 w-auto shrink-0 rounded" />
              ) : (
                <div className="h-24 w-16 shrink-0 rounded bg-gray-800" aria-hidden="true" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <SnapBody
                  item={item}
                  canAdd={canAdd}
                  showUndo={item.id === undoId}
                  busy={busy}
                  onPick={onPick}
                  onUndo={onUndo}
                />
                <SnapActions item={item} busy={busy} onDismiss={onDismiss} onRetry={onRetry} onLater={onLater} />
                {debug && item.trace && item.trace.length > 0 && <SnapTraceList steps={item.trace} turned={item.turned} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const STEP_LABEL: Record<StepName, string> = {
  find: "find",
  read: "read",
  embed: "picture",
  match: "lookup",
  symbol: "symbol",
  pictures: "printings",
};

/** Auto-add rate, pace, what a 100-card deck would take, and where the time goes. */
function SnapMetricsLine({ items, debug }: { items: SnapItem[]; debug: boolean }) {
  const metrics = snapMetrics(items);
  if (metrics.autoRate === null) return null;
  const parts = [`${Math.round(metrics.autoRate * 100)}% added on their own`];
  if (metrics.perMinute !== null) parts.push(`${metrics.perMinute.toFixed(1)} cards a minute`);
  if (metrics.deckMinutes !== null) parts.push(`a 100-card deck in about ${Math.ceil(metrics.deckMinutes)} min`);
  if (metrics.turned > 0) parts.push(`${metrics.turned} turned right side up`);
  const steps = (Object.entries(metrics.steps) as [StepName, number][])
    .filter(([, ms]) => ms >= 1)
    .sort((a, b) => b[1] - a[1])
    .map(([step, ms]) => `${STEP_LABEL[step]} ${Math.round(ms)} ms`);
  return (
    <div data-testid="snap-metrics" className="flex flex-col gap-1 text-xs text-gray-400">
      <p>{parts.join(", ")}</p>
      {debug && steps.length > 0 && <p>Average per card: {steps.join(", ")}</p>}
    </div>
  );
}

/** Dismiss, Try again, Rescan later: for the ones it didn't add. */
function SnapActions({
  item,
  busy,
  onDismiss,
  onRetry,
  onLater,
}: {
  item: SnapItem;
  busy: boolean;
  onDismiss?: (itemId: number) => void;
  onRetry?: (itemId: number) => void;
  onLater?: (itemId: number, later: boolean) => void;
}) {
  if (item.status !== "missed" && item.status !== "unsure") return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="snap-actions">
      {item.later && (
        <span className="rounded bg-yellow-100 px-2 py-0.5 text-xs text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300" data-testid="snap-later">
          Rescan later
        </span>
      )}
      {onRetry && item.retryFrame && (
        <Button type="button" onClick={() => onRetry(item.id)} disabled={busy}>
          Try again
        </Button>
      )}
      {onLater && (
        <Button type="button" onClick={() => onLater(item.id, !item.later)} disabled={busy}>
          {item.later ? "Unmark" : "Rescan later"}
        </Button>
      )}
      {onDismiss && (
        <Button type="button" onClick={() => onDismiss(item.id)} disabled={busy}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

const TONE_CLASS: Record<TraceStep["tone"], string> = {
  ok: "text-green-700 dark:text-green-400",
  warn: "text-yellow-700 dark:text-yellow-300",
  bad: "text-red-700 dark:text-red-400",
};
const TONE_MARK: Record<TraceStep["tone"], string> = { ok: "✓", warn: "!", bad: "✗" };

/** What the scanner did with this snap, step by step. */
function SnapTraceList({ steps, turned }: { steps: TraceStep[]; turned?: boolean }) {
  return (
    <details className="text-xs" data-testid="snap-trace">
      <summary className="cursor-pointer text-gray-400">
        What it did{turned ? " (turned it right side up)" : ""}
      </summary>
      <ol className="mt-2 flex flex-col gap-1">
        {steps.map((step, i) => (
          <li key={i} data-testid="snap-trace-step" data-tone={step.tone} className="flex gap-2">
            <span className={`${TONE_CLASS[step.tone]} w-3 shrink-0`} aria-hidden="true">
              {TONE_MARK[step.tone]}
            </span>
            <span className="min-w-0">
              <span className="font-semibold">{step.step}</span>
              {step.ms !== undefined && <span className="text-gray-500"> ({step.ms} ms)</span>}
              <span className="text-gray-700 dark:text-gray-300">: {step.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** One card at a time, and how long each takes, so a long queue reads as working, not stuck. */
function SnapPace({ items, working }: { items: SnapItem[]; working: number }) {
  const average = averageSnapMs(items);
  if (average === null && working === 0) return null;
  const parts: string[] = [];
  if (working > 0) parts.push(working > 1 ? `Working through ${working}, one at a time` : "Working on one");
  if (average !== null) parts.push(`about ${seconds(average)} a card`);
  if (average !== null && working > 1) parts.push(`done in about ${Math.ceil((average * working) / 1000)} s`);
  return (
    <p data-testid="snap-pace" className="text-xs text-gray-400">
      {parts.join(", ")}
    </p>
  );
}

/** Seconds since it started, ticking, while a snap is being worked out. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  return <> ({seconds(Math.max(0, now - since))})</>;
}

function SnapBody({
  item,
  canAdd,
  showUndo,
  busy,
  onPick,
  onUndo,
}: {
  item: SnapItem;
  canAdd: boolean;
  showUndo: boolean;
  busy: boolean;
  onPick: (itemId: number, option: MatchOption) => void;
  onUndo: (itemId: number) => void;
}) {
  const status = (
    <span className="text-xs text-gray-400" data-testid="snap-status" data-ms={item.ms}>
      {STATUS_LABEL[item.status]}
      {item.status === "identifying" && item.startedAt !== undefined && <Elapsed since={item.startedAt} />}
      {item.ms !== undefined && item.status !== "identifying" && ` in ${seconds(item.ms)}`}
    </span>
  );
  const note = item.note ? <p className="text-yellow-800 dark:text-yellow-300">{item.note}</p> : null;

  if (item.status === "added" && item.option) {
    return (
      <>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold" data-testid="snap-name">
              {item.option.name}
            </p>
            {item.option.detail && <p className="text-xs text-gray-400">{item.option.detail}</p>}
            {status}
          </div>
          {showUndo && (
            <Button type="button" onClick={() => onUndo(item.id)} disabled={busy}>
              Undo
            </Button>
          )}
        </div>
        {note}
      </>
    );
  }

  if (item.status === "unsure") {
    return (
      <>
        <div>
          <p>{item.ocrName ? `Read as "${item.ocrName}"` : "Couldn't read the name"}</p>
          {status}
        </div>
        {note}
        {(item.candidates?.length ?? 0) > 0 && (
          <OptionPicks
            options={item.candidates ?? []}
            disabled={!canAdd || busy}
            onPick={(option) => onPick(item.id, option)}
          />
        )}
        <Link href={searchHref(item.ocrName)} className="text-blue-400 underline">
          Find by hand
        </Link>
      </>
    );
  }

  if (item.status === "missed") {
    return (
      <>
        {status}
        {note}
        <p>
          Put it back down to rescan, or{" "}
          <Link href={searchHref(item.ocrName)} className="text-blue-400 underline">
            Find by hand
          </Link>
          .
        </p>
      </>
    );
  }

  return status;
}
