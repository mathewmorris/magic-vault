"use client";

import Link from "next/link";

import { DeckTile, NewDeckTile } from "~/components/deck/DeckTile";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { api } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { formatUsd } from "~/utils/price";
import { usePrefetchDeck } from "~/utils/usePrefetchDeck";

const IMPORT_LABEL = "Import a deck list";

export default function DecksPage() {
  const decksQuery = api.deck.getAll.useQuery();
  // Loads on its own so the list shows right away and the numbers follow.
  const { data: summaries, isLoading: summariesLoading } = api.deck.summaries.useQuery();
  const prefetchDeck = usePrefetchDeck();

  const decks = decksQuery.data ?? [];
  const totals = decks.reduce(
    (sum, deck) => ({
      cards: sum.cards + (summaries?.[deck.id]?.cardCount ?? deck.cardCount),
      cents: sum.cents + (summaries?.[deck.id]?.totalCents ?? 0),
    }),
    { cards: 0, cents: 0 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold">Your decks</h1>
          {decks.length > 0 && (
            <p className={mutedText}>
              {decks.length} {decks.length === 1 ? "deck" : "decks"} · {totals.cards.toLocaleString("en-US")}{" "}
              {totals.cards === 1 ? "card" : "cards"}
              {summaries && (
                <>
                  {" "}
                  worth <span className="font-semibold text-gray-900 dark:text-white">{formatUsd(totals.cents)}</span>
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/deck/create" className={primaryAction}>
            New deck
          </Link>
          <Link href="/deck/create?import=1" className={secondaryAction}>
            {IMPORT_LABEL}
          </Link>
          {isFeatureEnabled("copyTracking") && decks.length > 0 && (
            <Link href="/decks/placements" className={secondaryAction}>
              Put copies in decks
            </Link>
          )}
        </div>
      </div>

      {decksQuery.isLoading ? (
        <Spinner label="Loading decks" />
      ) : decksQuery.isError ? (
        <section className={`${panel} flex flex-wrap items-center gap-4`}>
          <p>Couldn&apos;t load your decks.</p>
          <button type="button" className={secondaryAction} onClick={() => void decksQuery.refetch()}>
            Try again
          </button>
        </section>
      ) : decks.length === 0 ? (
        <section className={`${panel} flex flex-col items-center gap-4 py-10 text-center`}>
          <h2 className="text-2xl font-bold">Build your first deck</h2>
          <p className={`max-w-md ${mutedText}`}>
            Got a list from Moxfield, Archidekt or a forum post? Paste it in and you&apos;re set. Or start from
            nothing and add cards one at a time. We&apos;ll check it&apos;s legal and show what you already own.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/deck/create" className={primaryAction}>
              Start a deck
            </Link>
            <Link href="/deck/create?import=1" className={secondaryAction}>
              {IMPORT_LABEL}
            </Link>
          </div>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Decks">
          {decks.map((deck) => (
            <DeckTile
              key={deck.id}
              deck={deck}
              summary={summaries?.[deck.id]}
              loading={summariesLoading}
              onPrefetch={() => prefetchDeck(deck.id)}
            />
          ))}
          <NewDeckTile />
        </ul>
      )}

      <Link href="/decks/deleted" className={`self-start text-sm underline ${mutedText}`}>
        Deleted decks
      </Link>
    </div>
  );
}
