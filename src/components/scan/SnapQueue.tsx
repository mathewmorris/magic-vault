"use client";

/**
 * Snap mode's list (see AiScanner): every card snapped, newest first, with
 * the picture that was taken, so you can check what went in. Added cards
 * say what they were added as (Undo on the last one), cards it wasn't sure
 * about offer their best guesses to tap, and ones it couldn't make out say
 * to put the card back down or find it by hand.
 */

import Link from "next/link";
import Button from "~/components/Button";
import { formatSnapSummary, snapSummary, type SnapItem } from "~/utils/scan/snapQueue";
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

export default function SnapQueue({ items, collectionName, canAdd, undoId, busy, onPick, onUndo, onClear }: Props) {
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
      {items.length === 0 ? (
        <p className="text-gray-400">Put a card down. Once the picture is good it snaps it and you can go to the next.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {newestFirst.map((item) => (
            <li
              key={item.id}
              data-testid="snap-item"
              data-status={item.status}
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
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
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
  const status = <span className="text-xs text-gray-400" data-testid="snap-status">{STATUS_LABEL[item.status]}</span>;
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
