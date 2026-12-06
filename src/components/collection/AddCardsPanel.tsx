"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import Spinner from "~/components/Spinner";
import { mutedText } from "~/components/home/styles";
import { api } from "~/utils/api";
import { smallImageUrl } from "~/utils/cardImage";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { ownedElsewhereLabel } from "~/utils/ownedLabel";
import { iconButton, RARITY_TEXT, textInput } from "./ui";
import { searchInputProps } from "~/components/searchInputProps";

type AddCardsPanelProps = {
  collectionId: string;
  /** Copies of each card already in the collection, by card id. */
  owned: Map<string, number>;
  onAdd: (cardId: string) => void;
  onClose: () => void;
};

const SEARCH_DELAY_MS = 300;
const RESULTS = 24;

/**
 * Card search that stays put beside the collection (a bottom sheet on a
 * phone), so you can add card after card without losing your place.
 */
export default function AddCardsPanel({ collectionId, owned, onAdd, onClose }: AddCardsPanelProps) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  // Cards added since the panel opened, newest first, so a mis-tap is easy to spot.
  const [added, setAdded] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => setName(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const search = api.card.search.useQuery(
    { name, limit: RESULTS },
    { enabled: name.length >= 2, keepPreviousData: true, staleTime: 60_000 },
  );
  const results = name.length >= 2 ? (search.data?.items ?? []) : [];
  // How many you own across everything, and which decks hold them (Mat's ask, Dec 6).
  const copies = isFeatureEnabled("deckCopies");
  const everywhere = api.card.owned.useQuery(
    { cardIds: results.map((card) => card.id) },
    { enabled: copies && results.length > 0, keepPreviousData: true, staleTime: 30_000 },
  );

  return (
    <aside
      aria-label="Add cards"
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[75vh] flex-col gap-3 rounded-t-2xl border-t border-gray-200 bg-white p-4 shadow-2xl lg:sticky lg:top-36 lg:z-0 lg:max-h-[calc(100vh-10rem)] lg:rounded-2xl lg:border lg:shadow-sm dark:border-gray-800 dark:bg-gray-950"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Add cards</h2>
        <button type="button" className={iconButton} aria-label="Close add cards" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        type="search"
        autoFocus
        aria-label="Card name"
        {...searchInputProps}
        placeholder="Type a card name"
        className={textInput}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <div className="flex items-center justify-between gap-2 text-sm">
        <Link
          href={`/scan?collection=${encodeURIComponent(collectionId)}`}
          className="font-semibold text-pink-600 underline dark:text-pink-300"
        >
          Scan cards instead
        </Link>
        {added.length > 0 && (
          <span className={mutedText} role="status">
            Added {added.length} {added.length === 1 ? "card" : "cards"}
          </span>
        )}
      </div>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {name.length < 2 ? (
          <p className={`text-sm ${mutedText}`}>Search by name. Each tap adds one copy.</p>
        ) : search.isError ? (
          <p role="alert" className="text-sm text-red-500">
            Couldn&apos;t search right now. Try again.
          </p>
        ) : search.isFetching && results.length === 0 ? (
          <Spinner label={`Searching for ${name}`} />
        ) : results.length === 0 ? (
          <p className={`text-sm ${mutedText}`}>No cards called &ldquo;{name}&rdquo;.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {results.map((card) => {
              const image = smallImageUrl(card);
              const have = owned.get(card.id) ?? 0;
              return (
                <li key={card.id} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-gray-50 dark:hover:bg-gray-900">
                  {image ? (
                    <Image src={image} width={49} height={68} alt="" className="rounded" unoptimized />
                  ) : (
                    <span className="h-[68px] w-[49px] shrink-0 rounded bg-gray-200 dark:bg-gray-800" />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{card.name}</span>
                    <span
                      className={`truncate text-xs font-semibold uppercase ${RARITY_TEXT[card.rarity ?? "common"] ?? ""}`}
                      title={card.set_name ?? undefined}
                    >
                      {card.set} · {card.collector_number}
                      <span className={`font-normal normal-case ${mutedText}`}> {card.set_name}</span>
                    </span>
                    <span className={`text-xs ${mutedText}`}>{have > 0 ? `You have ${have}` : "Not in this collection"}</span>
                    {copies && everywhere.data?.[card.id] && (
                      <span className={`truncate text-xs ${mutedText}`}>{ownedElsewhereLabel(everywhere.data[card.id])}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`${iconButton} shrink-0`}
                    aria-label={`Add ${card.name} (${card.set?.toUpperCase()} ${card.collector_number})`}
                    onClick={() => {
                      onAdd(card.id);
                      setAdded((current) => [card.id, ...current]);
                    }}
                  >
                    +
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
