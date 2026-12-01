"use client";

/**
 * A deck run builds a deck as you scan: every copy the run adds goes into
 * that deck's main board too, and a copy taken back out (Undo, a fixed
 * guess) comes out of it. This keeps the deck in step with the run's adds,
 * one copy at a time, in the background, so scanning never waits on it.
 *
 * It only counts what this run put in, so a run into a deck that already
 * has cards leaves those alone.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "~/utils/api";
import { deckChanges, type RunAdd } from "~/utils/scan/deckRun";

export function useRunDeckSync(deckId: string | null, adds: readonly RunAdd[]) {
  const addCard = api.deck.addCard.useMutation();
  const removeCard = api.deck.removeCard.useMutation();
  // The mutation objects change every render; the loop reads the latest.
  const callsRef = useRef({ add: addCard.mutateAsync, remove: removeCard.mutateAsync });
  callsRef.current = { add: addCard.mutateAsync, remove: removeCard.mutateAsync };

  /** Copies of each card this run has put in the deck so far. */
  const syncedRef = useRef(new Map<string, number>());
  const deckRef = useRef<string | null>(null);
  const addsRef = useRef(adds);
  addsRef.current = adds;
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pump = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      for (;;) {
        const id = deckRef.current;
        const change = id ? deckChanges(syncedRef.current, addsRef.current)[0] : undefined;
        if (!id || !change) break;
        const input = { deckId: id, cardId: change.cardId, board: "main" as const };
        try {
          if (change.delta > 0) await callsRef.current.add(input);
          else await callsRef.current.remove(input);
        } catch (failure) {
          // Left as it is: the next add tries again.
          setError(failure instanceof Error ? failure.message : "Something went wrong.");
          break;
        }
        // A new run (another deck) started meanwhile: its own count starts fresh.
        if (deckRef.current !== id) continue;
        const now = (syncedRef.current.get(change.cardId) ?? 0) + Math.sign(change.delta);
        if (now > 0) syncedRef.current.set(change.cardId, now);
        else syncedRef.current.delete(change.cardId);
        setError(null);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (deckRef.current !== deckId) {
      deckRef.current = deckId;
      syncedRef.current = new Map();
      setError(null);
    }
    void pump();
  }, [deckId, adds, pump]);

  return {
    /** Still putting cards in (or taking them out). */
    syncing: busy,
    /** The last copy that couldn't go in or out, until one does. */
    error,
  };
}
