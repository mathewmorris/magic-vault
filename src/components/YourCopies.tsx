"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useSession } from "next-auth/react";

import AddToPicker from "~/components/AddToPicker";
import { mutedText, panel, secondaryAction } from "~/components/home/styles";
import { api } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { ownedLabel, printingCopiesLabel, printingName } from "~/utils/ownedLabel";
import { signInHref } from "~/utils/signInHref";

const linkClass = "font-semibold text-pink-600 underline hover:text-pink-500 dark:text-pink-300";
// On a phone the two share the row, or take one each when a look's font is wide.
const actionClass = `${secondaryAction} min-h-[2.75rem] flex-1 whitespace-nowrap px-4 py-2 text-sm md:min-h-0 md:flex-none`;

/** One collection or deck holding copies of a printing (card.copiesByPrinting). */
type PrintingPlace = { kind: "collection" | "deck"; id: string; name: string; count: number; built?: boolean };

/** "Trade binder, Elves" as links, each with its count when there's more than one. */
function PlaceLinks({ places }: { places: { href: string; name: string; count: number }[] }) {
  return (
    <>
      {places.map((place, index) => (
        <Fragment key={place.href}>
          {index > 0 && ", "}
          <Link href={place.href} className={linkClass}>
            {place.name}
          </Link>
          {place.count > 1 && <span className={mutedText}> ({place.count})</span>}
        </Fragment>
      ))}
    </>
  );
}

/** "Trade binder (2), Elves" for collections and "Turtle (built)" for decks. */
function PrintingPlaces({ places }: { places: PrintingPlace[] }) {
  const collections = places.filter((place) => place.kind === "collection");
  const decks = places.filter((place) => place.kind === "deck");
  return (
    <>
      {collections.length > 0 && (
        <span className="block leading-relaxed md:leading-[inherit]">
          In{" "}
          <PlaceLinks
            places={collections.map((c) => ({ href: `/collection/${c.id}`, name: c.name, count: c.count }))}
          />
        </span>
      )}
      {decks.length > 0 && (
        <span className="block leading-relaxed md:leading-[inherit]">
          {decks.length === 1 ? "Deck: " : "Decks: "}
          <PlaceLinks
            places={decks.map((d) => ({
              href: `/deck/${d.id}`,
              name: d.built ? `${d.name} (built)` : d.name,
              count: d.count,
            }))}
          />
        </span>
      )}
    </>
  );
}

/**
 * Your copies printing by printing (Reid, issue 181): how many of each
 * printing you own and which collections and decks hold it, so a copy of
 * another printing isn't counted as this one.
 */
function CopiesByPrinting({ cardId }: { cardId: string }) {
  const copies = api.card.copiesByPrinting.useQuery({ cardId }, { staleTime: 30_000 });

  if (copies.isLoading) return <p className={`text-sm ${mutedText}`}>Checking your collections...</p>;
  if (copies.isError) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        Couldn&apos;t check your collections right now.
      </p>
    );
  }

  const rows = copies.data ?? [];
  const current = rows.find((row) => row.cardId === cardId);
  const others = rows.filter((row) => row.cardId !== cardId);
  const otherOwned = others.reduce((sum, row) => sum + row.owned, 0);

  return (
    <div className="flex flex-col gap-2 md:gap-3">
      <p data-testid="this-printing-count">
        {current && current.owned > 0
          ? `You have ${current.owned} of this printing`
          : "You have none of this printing"}
        {otherOwned > 0 && <span className={mutedText}>{` · ${otherOwned} in other printings`}</span>}
      </p>
      {rows.length > 0 && (
        // On a phone each fact gets its own line and a rule splits the printings;
        // from md up it's one sentence per printing.
        <ul
          className="flex flex-col divide-y divide-gray-200 dark:divide-gray-800 md:gap-2 md:divide-y-0"
          aria-label="Your copies by printing"
        >
          {rows.map((row) => {
            const isCurrent = row.cardId === cardId;
            return (
              <li
                key={row.cardId}
                className="flex flex-col gap-1.5 py-4 last:pb-2 md:gap-0 md:py-0 md:text-sm md:last:pb-0"
                data-testid="printing-copies"
              >
                <span className="flex flex-col items-start gap-1 md:block">
                  {isCurrent ? (
                    <span className="font-semibold">This printing</span>
                  ) : (
                    <Link href={`/card/${row.cardId}`} className={linkClass}>
                      {printingName(row)}
                    </Link>
                  )}
                  {isCurrent && <span className={mutedText}>{` (${printingName(row)})`}</span>}
                  <span className={mutedText}>
                    <span className="hidden md:inline">{" · "}</span>
                    <span data-testid="printing-count">{printingCopiesLabel(row)}</span>
                  </span>
                </span>
                <PrintingPlaces places={row.places} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Copies({ cardId, cardName }: { cardId: string; cardName: string }) {
  const byPrinting = isFeatureEnabled("cardCopiesByPrinting");
  const owned = api.card.owned.useQuery({ cardIds: [cardId] }, { staleTime: 30_000, enabled: !byPrinting });
  const mine = owned.data?.[cardId];
  const label = ownedLabel(mine);

  return (
    <>
      {byPrinting ? (
        <CopiesByPrinting cardId={cardId} />
      ) : owned.isLoading ? (
        <p className={`text-sm ${mutedText}`}>Checking your collections...</p>
      ) : owned.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Couldn&apos;t check your collections right now.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {label && mine ? (
            <p>
              {label} across{" "}
              <PlaceLinks
                places={mine.inCollections.map((c) => ({
                  href: `/collection/${c.collectionId}`,
                  name: c.name,
                  count: c.count,
                }))}
              />
            </p>
          ) : (
            <p className={mutedText}>None in your collections yet.</p>
          )}
          {mine && mine.inDecks.length > 0 && (
            <p>
              In{" "}
              <PlaceLinks
                places={mine.inDecks.map((d) => ({ href: `/deck/${d.deckId}`, name: d.name, count: d.count }))}
              />
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-3 md:gap-2">
        <AddToPicker cardId={cardId} cardName={cardName} show="collections" label="Add to collection" triggerClassName={actionClass} />
        <AddToPicker cardId={cardId} cardName={cardName} show="decks" label="Add to deck" triggerClassName={actionClass} />
      </div>
    </>
  );
}

/**
 * The card page's "Your copies" panel: how many you have and where, with
 * quick adds. Signed out, a link to sign in instead.
 */
export default function YourCopies({ cardId, cardName }: { cardId: string; cardName: string }) {
  const { status } = useSession();
  if (status === "loading") return null;

  if (status !== "authenticated") {
    return (
      <p className="text-sm">
        <Link href={signInHref(`/card/${cardId}`)} className={linkClass}>
          Sign in to track your copies
        </Link>
      </p>
    );
  }

  return (
    <section className={`${panel} flex flex-col gap-4 md:gap-3`} aria-labelledby="your-copies-heading">
      <h2 id="your-copies-heading" className="text-lg font-semibold">
        Your copies
      </h2>
      <Copies cardId={cardId} cardName={cardName} />
    </section>
  );
}
