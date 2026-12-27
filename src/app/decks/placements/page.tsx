"use client";

import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  ArrowIcon,
  CheckIcon,
  CollectionIcon,
  DeckIcon,
  MissingIcon,
  OtherVersionIcon,
  ProxyIcon,
  UndoIcon,
} from "~/components/copies/icons";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { useToast } from "~/components/toast";
import { api, type RouterOutputs } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";

type ReviewDeck = RouterOutputs["copies"]["placements"]["decks"][number];
type ReviewLine = ReviewDeck["lines"][number];

const BOARD_TAGS: Record<string, string> = { commander: "Commander", side: "Side" };

type Applied = { actionId: string; placed: number; where: string };

const chip = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold";

/**
 * Review and apply placements (issue 206, step 2b): which of your cards go
 * from which collection into which deck, shown as the cards themselves.
 * Nothing moves until you tap Put in, and Undo takes back the last one.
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
        toast.info("Nothing to put in. Your cards may have moved since this loaded.");
        return;
      }
      const where = result.decks.length === 1 ? result.decks[0]!.name : `${result.decks.length} decks`;
      setApplied({ actionId: result.actionId, placed: result.placed, where });
    },
    onError: () => toast.error("Couldn't put your cards in. Nothing moved. Try again."),
  });
  const undo = api.copies.undoPlacements.useMutation({
    onSuccess: (result) => {
      refresh();
      setApplied(null);
      toast.success(result.freed > 0 ? `Took ${cards(result.freed)} back out.` : "Those cards had already moved.");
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
        <h1 className="text-3xl font-bold">Put your cards in your decks</h1>
        <p className={mutedText}>Cards you own, matched to the decks that use them.</p>
      </div>

      {applied && (
        <div role="status" className={`${panel} flex flex-wrap items-center gap-3`} data-testid="placements-applied">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400">
            <CheckIcon className="h-5 w-5" />
          </span>
          <span className="font-semibold">
            {cards(applied.placed)} went into {applied.where}
          </span>
          <button
            type="button"
            className={secondaryAction}
            disabled={busy}
            onClick={() => undo.mutate({ actionId: applied.actionId })}
          >
            <UndoIcon />
            {undo.isLoading ? "Undoing..." : "Undo"}
          </button>
        </div>
      )}

      {!synced || review.isLoading ? (
        <Spinner label="Matching your cards to your decks" />
      ) : review.isError ? (
        <section className={`${panel} flex flex-wrap items-center gap-4`}>
          <p role="alert">Couldn&apos;t match your cards to your decks.</p>
          <button type="button" className={secondaryAction} onClick={() => void review.refetch()}>
            Try again
          </button>
        </section>
      ) : decks.length === 0 ? (
        <section className={`${panel} flex items-center gap-3`}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400">
            <CheckIcon className="h-6 w-6" />
          </span>
          <p className="font-semibold">All set. Every card you own is already in its deck.</p>
        </section>
      ) : (
        <>
          {decks.length > 1 && (
            <div>
              <button type="button" className={primaryAction} disabled={busy} onClick={() => apply.mutate({})}>
                {apply.isLoading ? "Putting them in..." : `Put all ${cards(review.data.placing)} in`}
              </button>
            </div>
          )}
          <ul className="flex flex-col gap-4" aria-label="Decks">
            {decks.map((deck) => (
              <DeckPanel
                key={deck.deckId}
                deck={deck}
                busy={busy}
                onPut={() => apply.mutate({ deckIds: [deck.deckId] })}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DeckPanel({ deck, busy, onPut }: { deck: ReviewDeck; busy: boolean; onPut: () => void }) {
  const from = [...new Set(deck.lines.flatMap((line) => line.from))];
  return (
    <li className={`${panel} flex flex-col gap-4`} data-testid="placement-deck">
      <div className="flex flex-wrap items-center gap-3">
        <span className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-purple-200 via-pink-100 to-amber-50 dark:from-purple-950 dark:via-gray-900 dark:to-pink-950">
          {deck.cover && <Image src={deck.cover} alt="" fill sizes="64px" className="object-cover" unoptimized />}
        </span>
        <div className="min-w-0 flex-1 basis-48">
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
          <Flow from={from} to={deck.name} />
        </div>
        <button
          type="button"
          className={`${primaryAction} w-full sm:w-auto`}
          disabled={busy}
          aria-label={`Put ${copies(deck.placing)} into ${deck.name}`}
          onClick={onPut}
        >
          Put {deck.placing === 1 ? "it" : `all ${deck.placing}`} in
        </button>
      </div>

      <ul className="flex flex-wrap gap-3" aria-label={`Going into ${deck.name}`}>
        {deck.lines.map((line) => (
          <CardTile key={`${line.board}-${line.cardId}`} line={line} showFrom={from.length > 1} />
        ))}
      </ul>

      <Counts deck={deck} />
    </li>
  );
}

/** "[box] Trade Binder → [deck] Angel Flyers": where these cards come from and go. */
function Flow({ from, to }: { from: string[]; to: string }) {
  return (
    <p className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${mutedText}`} data-testid="placement-flow">
      {from.map((name) => (
        <span key={name} className="inline-flex items-center gap-1">
          <CollectionIcon />
          {name}
        </span>
      ))}
      <ArrowIcon className="h-4 w-4 text-pink-600 dark:text-pink-300" />
      <span className="inline-flex items-center gap-1">
        <DeckIcon />
        {to}
      </span>
    </p>
  );
}

function CardTile({ line, showFrom }: { line: ReviewLine; showFrom: boolean }) {
  const tag = BOARD_TAGS[line.board];
  return (
    <li
      className="flex w-28 flex-col gap-1 sm:w-36"
      title={`${line.cardName}: your ${[...new Set(line.copies)].join(", ")}`}
      data-testid="placement-card"
    >
      <span className="relative block aspect-[488/680] overflow-hidden rounded-lg bg-gray-100 shadow-sm dark:bg-gray-900">
        {line.image ? (
          <Image src={line.image} alt={line.cardName} fill sizes="144px" className="object-cover" unoptimized />
        ) : (
          <span className="flex h-full items-center justify-center p-2 text-center text-xs">{line.cardName}</span>
        )}
        {line.count > 1 && (
          <span className="absolute right-1 top-1 rounded-full bg-pink-600 px-1.5 text-xs font-bold text-white shadow">
            ×{line.count}
          </span>
        )}
        {line.otherVersion && (
          <span className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-gray-900 shadow">
            <OtherVersionIcon className="h-3.5 w-3.5" title="Another version than the deck lists" />
          </span>
        )}
        {tag && (
          <span className="absolute inset-x-1 bottom-1 rounded bg-gray-900/80 text-center text-[10px] font-semibold uppercase tracking-wide text-white">
            {tag}
          </span>
        )}
      </span>
      {showFrom && (
        <span className={`flex items-center gap-1 truncate text-xs ${mutedText}`}>
          <CollectionIcon className="h-3 w-3" />
          {line.from.join(", ")}
        </span>
      )}
    </li>
  );
}

/** The deck's other slots, as icons: already in, proxies, still missing. */
function Counts({ deck }: { deck: ReviewDeck }) {
  if (deck.filled === 0 && deck.proxies === 0 && deck.missing === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="placement-counts">
      {deck.filled > 0 && (
        <span className={`${chip} bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400`}>
          <CheckIcon />
          {deck.filled} already in
        </span>
      )}
      {deck.proxies > 0 && (
        <span className={`${chip} bg-gray-100 text-gray-700 dark:bg-gray-900 dark:text-gray-300`}>
          <ProxyIcon />
          {deck.proxies} {deck.proxies === 1 ? "proxy" : "proxies"}
        </span>
      )}
      {deck.missing > 0 && (
        <span className={`${chip} bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400`}>
          <MissingIcon />
          {deck.missing} missing
        </span>
      )}
    </div>
  );
}

function cards(n: number): string {
  return `${n} ${n === 1 ? "card" : "cards"}`;
}

function copies(n: number): string {
  return `${n} ${n === 1 ? "copy" : "copies"}`;
}
