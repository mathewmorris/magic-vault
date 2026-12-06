"use client";

import { useId } from "react";
import { selectInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { type CollectionTarget, NEW_COLLECTION, NEW_COLLECTION_NAME } from "~/components/deck/useCollectionTarget";

/**
 * One line over the deck's cards (issue 157): says a card's count adds
 * the missing copies in one tap, and picks the collection they go to.
 */
export default function MissingCardsBar({ missing, collection }: { missing: number; collection: CollectionTarget }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" role="group" aria-label="Missing cards">
      <span className={mutedText}>
        Missing {missing} {missing === 1 ? "card" : "cards"}. Tap a card&apos;s count to add its missing copies to
      </span>
      <label htmlFor={`${id}-target`} className="sr-only">
        Collection for missing cards
      </label>
      <select
        id={`${id}-target`}
        className={selectInput}
        value={collection.target ?? ""}
        disabled={collection.loading || collection.busy}
        onChange={(e) => collection.setTarget(e.target.value)}
      >
        {collection.loading && <option value="">Loading collections...</option>}
        {collection.collections.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name ?? NEW_COLLECTION_NAME}
          </option>
        ))}
        {!collection.loading && <option value={NEW_COLLECTION}>New collection ({NEW_COLLECTION_NAME})</option>}
      </select>
    </div>
  );
}
