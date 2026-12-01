"use client";

/**
 * A deck run builds a deck as you scan: every copy the run adds goes into
 * that deck's main board too, and a copy taken back out (Undo, a fixed
 * guess) comes out of it. This keeps the deck in step with the run's adds,
 * one copy at a time, in the background, so scanning never waits on it.
 *
 * A new deck (no id yet) is only made when the first card goes in, so a run
 * abandoned before any card leaves no empty deck behind. onCreated hears its
 * id.
 *
 * It only counts what this run put in, so a run into a deck that already
 * has cards leaves those alone.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "~/utils/api";
import { deckChanges, type RunAdd } from "~/utils/scan/deckRun";

/** The run's deck: key tells runs apart, id is null until it's made. */
export type SyncDeck = { key: string; id: string | null; name: string };

export function useRunDeckSync(
  deck: SyncDeck | null,
  adds: readonly RunAdd[],
  onCreated?: (id: string) => void,
) {
  const createDeck = api.deck.create.useMutation();
  const addCard = api.deck.addCard.useMutation();
  const removeCard = api.deck.removeCard.useMutation();
  // The mutation objects change every render; the loop reads the latest.
  const callsRef = useRef({ create: createDeck.mutateAsync, add: addCard.mutateAsync, remove: removeCard.mutateAsync });
  callsRef.current = { create: createDeck.mutateAsync, add: addCard.mutateAsync, remove: removeCard.mutateAsync };
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;

  /** Copies of each card this run has put in the deck so far. */
  const syncedRef = useRef(new Map<string, number>());
  /** This hook's own copy of the deck, so a deck it made keeps its id. */
  const deckRef = useRef<SyncDeck | null>(null);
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
        const current = deckRef.current;
        const change = current ? deckChanges(syncedRef.current, addsRef.current)[0] : undefined;
        if (!current || !change) break;
        try {
          if (!current.id) {
            // Nothing's in it yet, so the first change is always an add.
            const made = await callsRef.current.create({ name: current.name, format: "commander" });
            current.id = made.id;
            onCreatedRef.current?.(made.id);
            continue;
          }
          const input = { deckId: current.id, cardId: change.cardId, board: "main" as const };
          if (change.delta > 0) await callsRef.current.add(input);
          else await callsRef.current.remove(input);
        } catch (failure) {
          // Left as it is: the next add tries again.
          setError(failure instanceof Error ? failure.message : "Something went wrong.");
          break;
        }
        // A new run (another deck) started meanwhile: its own count starts fresh.
        if (deckRef.current !== current) continue;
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

  const key = deck?.key ?? null;
  const id = deck?.id ?? null;
  const name = deck?.name ?? "";
  useEffect(() => {
    const current = deckRef.current;
    if ((current?.key ?? null) !== key) {
      deckRef.current = key === null ? null : { key, id, name };
      syncedRef.current = new Map();
      setError(null);
    } else if (current) {
      // Renamed before it was made: it's made with the new name.
      current.name = name;
      current.id ??= id;
    }
    void pump();
  }, [key, id, name, adds, pump]);

  return {
    /** Still putting cards in (or taking them out). */
    syncing: busy,
    /** The last copy that couldn't go in or out, until one does. */
    error,
  };
}
