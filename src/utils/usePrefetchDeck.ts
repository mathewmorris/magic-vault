"use client";

import { useCallback } from "react";
import { api } from "~/utils/api";

/** How long deck data loaded ahead of a click counts as fresh. */
export const DECK_PREFETCH_STALE_TIME = 30_000;

/**
 * Loads a deck page's data on hover or focus, so opening a deck from a list
 * shows it right away. Each deck is only fetched once per stale window.
 */
export function usePrefetchDeck() {
  const utils = api.useUtils();

  return useCallback(
    (deckId: string) => {
      void utils.deck.getById.prefetch({ id: deckId }, { staleTime: DECK_PREFETCH_STALE_TIME });
      void utils.deck.ownership.prefetch({ deckId }, { staleTime: DECK_PREFETCH_STALE_TIME });
    },
    [utils],
  );
}
