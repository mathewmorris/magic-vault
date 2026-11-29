"use client";

import Link from "next/link";

import { DeletedTile } from "~/components/DeletedTile";
import { artCredit, ColorPips, DeckArt, FormatBadge } from "~/components/deck/DeckTile";
import { mutedText, panel } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { mutationErrorMessage } from "~/utils/toastMessages";

export default function DeletedDecksPage() {
  const toast = useToast();
  const utils = api.useUtils();
  const deleted = api.deck.deleted.useQuery();

  const refresh = () =>
    Promise.all([utils.deck.deleted.invalidate(), utils.deck.getAll.invalidate(), utils.deck.summaries.invalidate()]);

  const recover = api.deck.recover.useMutation({
    onSuccess: async (deck) => {
      await refresh();
      toast.success(`"${deck.name}" is back in your decks.`);
    },
    onError: (error) => toast.error(mutationErrorMessage("recover that deck", error)),
  });

  const destroy = api.deck.destroy.useMutation({
    onSuccess: async (deck) => {
      await refresh();
      toast.success(`Deleted "${deck.name}" for good.`);
    },
    onError: (error) => toast.error(mutationErrorMessage("delete that deck", error)),
  });

  const decks = deleted.data ?? [];
  const busy = recover.isLoading || destroy.isLoading;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/decks" className={`self-start text-sm underline ${mutedText}`}>
          Back to your decks
        </Link>
        <h1 className="text-3xl font-bold">Deleted decks</h1>
        <p className={mutedText}>Changed your mind? Bring a deck back, or clear it out for good.</p>
      </div>

      {deleted.isLoading ? (
        <Spinner label="Loading deleted decks" />
      ) : deleted.isError ? (
        <p className="text-red-600 dark:text-red-400">Couldn&apos;t load your deleted decks. Try again in a bit.</p>
      ) : decks.length === 0 ? (
        <section className={`${panel} py-10 text-center`}>
          <h2 className="text-xl font-semibold">Nothing in here</h2>
          <p className={`mt-1 ${mutedText}`}>Decks you delete wait here in case you want them back.</p>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Deleted decks">
          {decks.map((deck) => (
            <DeletedTile
              key={deck.id}
              name={deck.name}
              deletedAt={deck.deletedAt}
              art={<DeckArt cover={deck.cover} hoverZoom={false} />}
              details={
                <>
                  <FormatBadge format={deck.format} />
                  <span>
                    {deck.cardCount} {deck.cardCount === 1 ? "card" : "cards"}
                  </span>
                  <ColorPips colors={deck.colors} />
                  {deck.cover && <span className="w-full text-[10px]">{artCredit(deck.cover)}</span>}
                </>
              }
              busy={busy}
              onRecover={() => recover.mutate({ deckId: deck.id })}
              onDestroy={() => destroy.mutate({ deckId: deck.id })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
