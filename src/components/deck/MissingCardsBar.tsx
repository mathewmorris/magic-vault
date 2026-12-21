"use client";

import { useId } from "react";
import { selectInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { type CollectionTarget, NEW_COLLECTION, NEW_COLLECTION_NAME } from "~/components/deck/useCollectionTarget";
import { useNeverShorter } from "~/utils/useNeverShorter";

/**
 * One line over the deck's cards (issue 157): says a card's count adds
 * the missing copies in one tap, and picks the collection they go to.
 */
export default function MissingCardsBar({
  missing,
  collection,
  addCopies = false,
}: {
  missing: number;
  collection: CollectionTarget;
  /** "+1" on cards you own enough of (issue 198): the picker stays up when nothing's missing. */
  addCopies?: boolean;
}) {
  const id = useId();
  // Once it's on screen it never gets shorter, so getting the last card (or
  // marking the last proxy) doesn't pull the list up under your thumb.
  const { ref, style } = useNeverShorter<HTMLDivElement>();
  const done = missing <= 0;
  return (
    <div
      ref={ref}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
      style={style}
      role="group"
      aria-label="Missing cards"
    >
      <span className={mutedText}>
        {done && addCopies ? (
          "Nothing missing. Tap +1 on a card to add another copy to"
        ) : done ? (
          "Nothing missing now."
        ) : (
          <>
            Missing {missing} {missing === 1 ? "card" : "cards"}. Tap a card&apos;s count to add its missing copies to
          </>
        )}
      </span>
      {(!done || addCopies) && (
        <>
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
        </>
      )}
    </div>
  );
}
