"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useSession } from "next-auth/react";

import AddToPicker from "~/components/AddToPicker";
import { mutedText, panel, secondaryAction } from "~/components/home/styles";
import { api } from "~/utils/api";
import { ownedLabel } from "~/utils/ownedLabel";
import { signInHref } from "~/utils/signInHref";

const linkClass = "font-semibold text-pink-600 underline hover:text-pink-500 dark:text-pink-300";
const actionClass = `${secondaryAction} px-4 py-2 text-sm`;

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

function Copies({ cardId, cardName }: { cardId: string; cardName: string }) {
  const owned = api.card.owned.useQuery({ cardIds: [cardId] }, { staleTime: 30_000 });
  const mine = owned.data?.[cardId];
  const label = ownedLabel(mine);

  return (
    <>
      {owned.isLoading ? (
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
      <div className="flex flex-wrap gap-2">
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
    <section className={`${panel} flex flex-col gap-3`} aria-labelledby="your-copies-heading">
      <h2 id="your-copies-heading" className="text-lg font-semibold">
        Your copies
      </h2>
      <Copies cardId={cardId} cardName={cardName} />
    </section>
  );
}
