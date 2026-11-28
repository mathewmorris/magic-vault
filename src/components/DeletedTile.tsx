"use client";

import { type ReactNode, useState } from "react";

import { mutedText, primaryAction, secondaryAction } from "~/components/home/styles";

const dangerAction =
  "inline-flex items-center justify-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:opacity-50";

const smallPrimary = `${primaryAction} !px-4 !py-2 text-sm disabled:opacity-50`;
const smallSecondary = `${secondaryAction} !px-4 !py-2 text-sm disabled:opacity-50`;

const deletedOn = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

type DeletedTileProps = {
  /** What the buttons and region are named after, like the deck's name. */
  name: string;
  deletedAt: Date | string | null;
  /** The art band on top (DeckArt, or a placeholder). */
  art: ReactNode;
  /** A line under the name, like "Commander · 100 cards". */
  details?: ReactNode;
  busy?: boolean;
  onRecover: () => void;
  onDestroy: () => void;
};

/**
 * A deleted deck or collection, with Recover and Delete permanently. Delete
 * permanently asks once more right in the tile before anything goes.
 */
export function DeletedTile({ name, deletedAt, art, details, busy = false, onRecover, onDestroy }: DeletedTileProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <li
      aria-label={name}
      className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-950"
    >
      <div className="opacity-70 grayscale-[40%]">{art}</div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold leading-tight">{name}</h2>
          {details && <div className={`flex flex-wrap items-center gap-2 text-sm ${mutedText}`}>{details}</div>}
          {deletedAt && <p className={`text-xs ${mutedText}`}>Deleted {deletedOn.format(new Date(deletedAt))}</p>}
        </div>
        {confirming ? (
          <div className="mt-auto flex flex-col gap-2">
            <p className="text-sm font-semibold">Gone for good, no undo. Sure?</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={dangerAction} disabled={busy} onClick={onDestroy}>
                Yes, delete it
              </button>
              <button type="button" className={smallSecondary} disabled={busy} onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-auto flex flex-wrap gap-2">
            <button type="button" className={smallPrimary} disabled={busy} onClick={onRecover} aria-label={`Recover ${name}`}>
              Recover
            </button>
            <button
              type="button"
              className={smallSecondary}
              disabled={busy}
              onClick={() => setConfirming(true)}
              aria-label={`Delete ${name} permanently`}
            >
              Delete permanently
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/** The art band for a tile with no art. */
export function PlaceholderArt() {
  return (
    <span className="flex aspect-[16/9] items-center justify-center bg-gradient-to-br from-purple-200 via-pink-100 to-amber-50 text-4xl dark:from-purple-950 dark:via-gray-900 dark:to-pink-950">
      <span className="opacity-40" aria-hidden>
        ✦
      </span>
    </span>
  );
}
