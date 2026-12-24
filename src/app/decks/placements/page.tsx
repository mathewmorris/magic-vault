"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";

const BOARD_NAMES: Record<string, string> = { commander: "Commander", main: "Main", side: "Sideboard" };

type Applied = { actionId: string; text: string };

/**
 * Review and apply placements (issue 206, step 2b): where your free copies
 * would go in your decks, deck by deck. Nothing moves until you tap Put them
 * in, and Undo takes back the last one.
 */
export default function PlacementsPage() {
  if (!isFeatureEnabled("copyTracking")) notFound();
  return <Placements />;
}

function Placements() {
  const toast = useToast();
  const utils = api.useUtils();
  const [applied, setApplied] = useState<Applied | null>(null);

  // Bring copies in step with your collections first, so the review is current.
  const sync = api.copies.sync.useMutation();
  const syncRef = useRef(sync.mutate);
  useEffect(() => {
    syncRef.current();
  }, []);
  const synced = sync.isSuccess || sync.isError;
  const review = api.copies.placements.useQuery(undefined, { enabled: synced });

  const refresh = () => {
    void utils.copies.invalidate();
    void utils.deck.invalidate();
  };
  const apply = api.copies.applyPlacements.useMutation({
    onSuccess: (result) => {
      refresh();
      if (!result.actionId || result.placed === 0) {
        toast.info("Nothing to put in. Your copies may have moved since this loaded.");
        return;
      }
      const where = result.decks.length === 1 ? result.decks[0]!.name : `${result.decks.length} decks`;
      setApplied({ actionId: result.actionId, text: `Put ${copies(result.placed)} into ${where}.` });
    },
    onError: () => toast.error("Couldn't put your copies in. Nothing moved. Try again."),
  });
  const undo = api.copies.undoPlacements.useMutation({
    onSuccess: (result) => {
      refresh();
      setApplied(null);
      toast.success(result.freed > 0 ? `Took ${copies(result.freed)} back out.` : "Those copies had already moved.");
    },
    onError: () => toast.error("Couldn't undo that. Try again."),
  });
  const busy = apply.isLoading || undo.isLoading;

  const decks = review.data?.decks ?? [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/decks" className={`text-sm ${mutedText} hover:underline`}>
          ← Your decks
        </Link>
        <h1 className="text-3xl font-bold">Put your copies in your decks</h1>
        <p className={`max-w-2xl ${mutedText}`}>
          Each copy you own can sit in one deck. Here&apos;s where your free copies would go: Built decks first, then the
          deck you changed most recently. Any version counts unless a deck card asks for its exact printing, and nothing
          comes out of a deck it&apos;s already in. Nothing moves until you say so.
        </p>
      </div>

      {applied && (
        <div role="status" className={`${panel} flex flex-wrap items-center gap-3`} data-testid="placements-applied">
          <span className="font-semibold">{applied.text}</span>
          <button
            type="button"
            className={secondaryAction}
            disabled={busy}
            onClick={() => undo.mutate({ actionId: applied.actionId })}
          >
            {undo.isLoading ? "Undoing..." : "Undo"}
          </button>
        </div>
      )}

      {!synced || review.isLoading ? (
        <Spinner label="Working out where your copies go" />
      ) : review.isError ? (
        <section className={`${panel} flex flex-wrap items-center gap-4`}>
          <p role="alert">Couldn&apos;t work out where your copies go.</p>
          <button type="button" className={secondaryAction} onClick={() => void review.refetch()}>
            Try again
          </button>
        </section>
      ) : decks.length === 0 ? (
        <section className={panel}>
          <p className="font-semibold">Nothing to put in right now.</p>
          <p className={mutedText}>
            Your free copies are already in decks, or none of your decks list them. Cards you don&apos;t own stay
            missing until you add them to a collection.
          </p>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={primaryAction}
              disabled={busy}
              onClick={() => apply.mutate({})}
            >
              {apply.isLoading
                ? "Putting them in..."
                : review.data.placing === 1
                  ? "Put 1 copy in"
                  : `Put all ${copies(review.data.placing)} in`}
            </button>
            <span className={mutedText}>
              {decks.length} {decks.length === 1 ? "deck" : "decks"} would get copies.
            </span>
          </div>
          <ul className="flex flex-col gap-4" aria-label="Decks">
            {decks.map((deck) => (
              <li key={deck.deckId} className={`${panel} flex flex-col gap-3`} data-testid="placement-deck">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold">
                      <Link href={`/deck/${deck.deckId}`} className="hover:underline">
                        {deck.name}
                      </Link>
                      {deck.built && (
                        <span className="ml-2 rounded-full bg-green-50 px-2 py-0.5 align-middle text-xs font-semibold text-green-700 dark:bg-green-950/50 dark:text-green-400">
                          Built
                        </span>
                      )}
                    </h2>
                    <p className={`text-sm ${mutedText}`}>{deckLine(deck)}</p>
                  </div>
                  <button
                    type="button"
                    className={secondaryAction}
                    disabled={busy}
                    aria-label={`Put ${copies(deck.placing)} into ${deck.name}`}
                    onClick={() => apply.mutate({ deckIds: [deck.deckId] })}
                  >
                    Put these in
                  </button>
                </div>
                <details>
                  <summary className="cursor-pointer text-sm font-semibold">
                    {deck.lines.length} {deck.lines.length === 1 ? "card" : "cards"}
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1 text-sm">
                    {deck.lines.map((line) => (
                      <li key={`${line.board}-${line.cardId}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span>
                          {line.count > 1 ? `${line.count}× ` : ""}
                          {line.cardName}
                          {line.board !== "main" && <span className={mutedText}> · {BOARD_NAMES[line.board] ?? line.board}</span>}
                        </span>
                        <span className={mutedText}>
                          your {[...new Set(line.copies)].join(", ")}
                          {line.otherVersion ? " (another version)" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function copies(n: number): string {
  return `${n} ${n === 1 ? "copy" : "copies"}`;
}

/** "12 copies go in · 3 already here · 2 still missing". */
function deckLine(deck: { placing: number; filled: number; missing: number; proxies: number }): string {
  const parts = [`${copies(deck.placing)} ${deck.placing === 1 ? "goes" : "go"} in`];
  if (deck.filled > 0) parts.push(`${deck.filled} already here`);
  if (deck.proxies > 0) parts.push(`${deck.proxies} ${deck.proxies === 1 ? "proxy" : "proxies"}`);
  if (deck.missing > 0) parts.push(`${deck.missing} still missing`);
  return parts.join(" · ");
}
