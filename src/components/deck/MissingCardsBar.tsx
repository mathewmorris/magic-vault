"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { selectInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { type CollectionTarget, NEW_COLLECTION, NEW_COLLECTION_NAME } from "~/components/deck/useCollectionTarget";

/**
 * One line over the deck's cards (issue 157): says a card's count adds
 * the missing copies in one tap, and picks the collection they go to.
 */
export default function MissingCardsBar({ missing, collection }: { missing: number; collection: CollectionTarget }) {
  const id = useId();
  // Once it's on screen it never gets shorter, so getting the last card (or
  // marking the last proxy) doesn't pull the list up under your thumb.
  const ref = useRef<HTMLDivElement>(null);
  const [minHeight, setMinHeight] = useState(0);
  const keepTallest = useCallback(() => {
    const height = ref.current?.offsetHeight ?? 0;
    setMinHeight((current) => (height > current ? height : current));
  }, []);
  useLayoutEffect(keepTallest, [missing, keepTallest]);
  // It also grows without a new count: on a phone the collection picker wraps
  // to a second line once the collections load or the screen narrows. Measure
  // then too, or the line drops back to one row when nothing's missing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(keepTallest);
    observer.observe(el);
    return () => observer.disconnect();
  }, [keepTallest]);
  const done = missing <= 0;
  return (
    <div
      ref={ref}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
      style={minHeight > 0 ? { minHeight } : undefined}
      role="group"
      aria-label="Missing cards"
    >
      <span className={mutedText}>
        {done ? (
          "Nothing missing now."
        ) : (
          <>
            Missing {missing} {missing === 1 ? "card" : "cards"}. Tap a card&apos;s count to add its missing copies to
          </>
        )}
      </span>
      {!done && (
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
