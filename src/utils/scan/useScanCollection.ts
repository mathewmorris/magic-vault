"use client";

/**
 * The "add what you scan to a collection" side of /scan, shared by the
 * title-OCR scanner and the AI scanner: who's signed in, which collection
 * cards go to, adding and undoing, and the session tally.
 *
 * With review on (the scanReview flag), add, undo and remove work on a
 * review list kept in this browser (~/utils/scan/stagedScans) instead of the
 * database, so the scanners above work the same either way. Nothing reaches
 * the collection, or a deck run's deck, until addAll.
 */

import { useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collectionLabel, DEFAULT_COLLECTION_NAME } from "~/components/scan/CollectionPicker";
import { api } from "~/utils/api";
import { signInHref } from "~/utils/signInHref";
import {
  pickInitialCollection,
  readLastCollectionId,
  saveLastCollectionId,
} from "~/utils/scan/lastCollection";
import { type AddedCard } from "~/utils/scan/scanSession";
import type { MatchOption } from "~/components/scan/ScanMatches";
import { isFeatureEnabled } from "~/utils/featureFlags";
import type { GuessTier } from "~/utils/recognition/scanLoop";
import {
  EMPTY_STAGING,
  newStagedKey,
  readStaging,
  setStagedCommander,
  stageCard,
  swapStaged,
  unstageKey,
  unstageLast,
  unstageLatest,
  updateStaged,
  upsertDeck,
  writeStaging,
  type StagedCard,
  type StagedDeck,
  type Staging,
} from "~/utils/scan/stagedScans";

export type ScanAuth = "signed-in" | "signed-out" | "loading";

/** Where scans go with review on. */
export const REVIEW_LIST_NAME = "your review list";

/** What a scanner adds: a card, and with the AI scanner which printing and finish. */
export type ScanMatch = { id: string; name: string } & Partial<Omit<MatchOption, "id" | "name">>;
/** Added on a guess, with what else it might be (shown in the review list). */
export type AddExtra = { guess?: { tier: GuessTier; options: MatchOption[] } };

export function useScanCollection(
  requestedCollection: string | null,
  options: { review?: boolean; suggestFinish?: boolean } = {},
) {
  const utils = api.useUtils();
  const { status, data: sessionData } = useSession();
  const auth: ScanAuth =
    status === "authenticated" ? "signed-in" : status === "unauthenticated" ? "signed-out" : "loading";
  const [review] = useState(() => options.review ?? isFeatureEnabled("scanReview"));
  // The scanner's finish (nonfoil unless it's sure of foil) is part of deck
  // run v2. Without it, a card goes in with no finish, so the server picks
  // its usual one, as before.
  const [suggestFinish] = useState(() => options.suggestFinish ?? isFeatureEnabled("deckRunV2"));
  // Whose review list this is: each user has their own in this browser.
  const owner = auth === "signed-in" ? (sessionData?.user?.id ?? "signed-in") : null;

  const collectionsQuery = api.collection.getAll.useQuery(undefined, {
    enabled: auth === "signed-in",
  });
  const collections = useMemo(() => collectionsQuery.data ?? [], [collectionsQuery.data]);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [added, setAdded] = useState<AddedCard[]>([]);
  const [addedName, setAddedName] = useState<string | null>(null);
  const addCard = api.collection.addCard.useMutation();
  const removeCard = api.collection.removeCard.useMutation();
  const createCollection = api.collection.create.useMutation();
  const createDeck = api.deck.create.useMutation();
  const addToDeck = api.deck.addCard.useMutation();
  // The default collection being made, so two quick adds don't make two.
  const creatingRef = useRef<Promise<{ id: string; name: string | null }> | null>(null);
  // React Query keeps reset stable across renders, unlike the mutation object.
  const resetAddCard = addCard.reset;
  const signInUrl = signInHref(
    requestedCollection ? `/scan?collection=${encodeURIComponent(requestedCollection)}` : "/scan",
  );

  // Once the collections load, start with the one from the URL, then the last
  // one used, then the first. Also covers the current one going away.
  useEffect(() => {
    if (!collectionsQuery.data) return;
    if (collectionId && collections.some((collection) => collection.id === collectionId)) return;
    setCollectionId(
      pickInitialCollection(collections, {
        requested: requestedCollection,
        remembered: readLastCollectionId(),
      }),
    );
  }, [collectionsQuery.data, collections, collectionId, requestedCollection]);

  const collection = collections.find((entry) => entry.id === collectionId) ?? null;
  // No collections yet: the first add makes one, so scanning needs no setup.
  const needsDefault = auth === "signed-in" && collectionsQuery.data !== undefined && collections.length === 0;
  const collectionName = collection
    ? collectionLabel(collection.name)
    : needsDefault
      ? DEFAULT_COLLECTION_NAME
      : null;

  const chooseCollection = useCallback((id: string) => {
    setCollectionId(id);
    saveLastCollectionId(id);
  }, []);

  /** Forget the last add's "Added X" message and error, e.g. for a new scan. */
  const clearAdded = useCallback(() => {
    setAddedName(null);
    resetAddCard();
  }, [resetAddCard]);

  const makeDefaultCollection = () => {
    creatingRef.current ??= createCollection
      .mutateAsync({ name: DEFAULT_COLLECTION_NAME, cards: [] })
      .then((created) => {
        setCollectionId(created.id);
        saveLastCollectionId(created.id);
        void utils.collection.getAll.invalidate();
        return created;
      })
      .finally(() => {
        creatingRef.current = null;
      });
    return creatingRef.current;
  };

  // ===== Review mode: the review list =====

  /** The review list, and whose it is (null until it's loaded, so nothing is saved over it). */
  const [staging, setStaging] = useState<Staging & { owner: string | null }>({ ...EMPTY_STAGING, owner: null });
  /** Cards Add all put in this session (they still count for a deck run). */
  const [committed, setCommitted] = useState<AddedCard[]>([]);
  const [addingAll, setAddingAll] = useState(false);
  const [addAllError, setAddAllError] = useState<string | null>(null);
  /** The deck a deck run is building: cards scanned meanwhile are for it. */
  const runDeckRef = useRef<string | null>(null);
  const stagingRef = useRef(staging);
  stagingRef.current = staging;
  /** Changes the list, keeping whose it is. */
  const editStaging = useCallback((change: (current: Staging) => Staging) => {
    setStaging((current) => ({ ...change(current), owner: current.owner }));
  }, []);

  useEffect(() => {
    if (!review) return;
    setStaging(owner ? { ...readStaging(owner), owner } : { ...EMPTY_STAGING, owner: null });
  }, [review, owner]);

  useEffect(() => {
    if (staging.owner) writeStaging(staging.owner, { cards: staging.cards, decks: staging.decks });
  }, [staging]);

  const reviewAdded = useMemo(() => [...committed, ...staging.cards], [committed, staging.cards]);

  const stage = (match: ScanMatch, extra: AddExtra): boolean => {
    if (auth !== "signed-in") return false;
    const deckKey = runDeckRef.current;
    const card: StagedCard = {
      key: newStagedKey(),
      cardId: match.id,
      name: match.name,
      collectionId: collection?.id ?? "",
      collectionName: collectionName ?? "",
      imageUrl: match.imageUrl ?? null,
      ...(match.detail ? { detail: match.detail } : {}),
      ...(match.finishes ? { finishes: match.finishes } : {}),
      // Nonfoil unless the scanner was sure enough of another finish (stagedFinish).
      finish: suggestFinish ? (match.finish ?? (match.finishes ? "nonfoil" : null)) : null,
      ...(extra.guess ? { guess: extra.guess } : {}),
      ...(deckKey ? { deckKey, board: "main" as const } : {}),
    };
    editStaging((current) => stageCard(current, card));
    setAddedName(match.name);
    return true;
  };

  /** A deck run starts (or its deck is renamed), or ends (null). */
  const setRunDeck = useCallback((deck: StagedDeck | null) => {
    runDeckRef.current = deck?.key ?? null;
    if (deck) editStaging((current) => upsertDeck(current, deck));
  }, [editStaging]);

  /**
   * Puts every card on the review list into the chosen collection (and its
   * deck run's deck, making a new deck first), one at a time, taking each
   * off the list once it's in. Stops at the first one that fails, so Add
   * all again picks up where it left off.
   */
  const addAll = async () => {
    if (addingAll) return;
    setAddingAll(true);
    setAddAllError(null);
    try {
      let target: { id: string; name: string } | null = collection
        ? { id: collection.id, name: collectionName ?? "" }
        : null;
      if (!target && needsDefault) {
        const created = await makeDefaultCollection();
        target = { id: created.id, name: collectionLabel(created.name) };
      }
      if (!target) return;
      for (const card of stagingRef.current.cards) {
        let deckId: string | null = null;
        if (card.deckKey) {
          const deck = stagingRef.current.decks.find((entry) => entry.key === card.deckKey);
          if (deck) {
            deckId = deck.id;
            if (!deckId) {
              const made = await createDeck.mutateAsync({ name: deck.name, format: "commander" });
              deckId = made.id;
              const update = { ...deck, id: made.id };
              editStaging((current) => upsertDeck(current, update));
              stagingRef.current = { ...upsertDeck(stagingRef.current, update), owner: stagingRef.current.owner };
            }
          }
        }
        if (!card.inCollection) {
          await addCard.mutateAsync({
            collectionId: target.id,
            cardId: card.cardId,
            ...(card.finish ? { finish: card.finish as "nonfoil" | "foil" | "etched" } : {}),
          });
          editStaging((current) => updateStaged(current, card.key, { inCollection: true }));
        }
        if (deckId) await addToDeck.mutateAsync({ deckId, cardId: card.cardId, board: card.board ?? "main" });
        const done = { cardId: card.cardId, name: card.name, collectionId: target.id, collectionName: target.name };
        editStaging((current) => unstageKey(current, card.key, runDeckRef.current));
        setCommitted((list) => [...list, done]);
      }
      saveLastCollectionId(target.id);
      setAddedName(null);
    } catch (failure) {
      setAddAllError(failure instanceof Error ? failure.message : "Something went wrong.");
    } finally {
      setAddingAll(false);
      void utils.collection.cards.invalidate();
      void utils.collection.getAll.invalidate();
      void utils.deck.getAll.invalidate();
    }
  };

  /**
   * Add one copy. Resolves true once it's in, false if it couldn't be added
   * (the error shows in addError). Each call settles on its own, so adds
   * made close together are all counted.
   */
  const add = (match: ScanMatch, extra: AddExtra = {}): Promise<boolean> => {
    if (review) return Promise.resolve(stage(match, extra));
    if (!collection) {
      if (!needsDefault) return Promise.resolve(false);
      return makeDefaultCollection()
        .then((created) => addTo(match, { collectionId: created.id, collectionName: collectionLabel(created.name) }))
        .catch(() => false); // createCollection.error shows it
    }
    return addTo(match, { collectionId: collection.id, collectionName: collectionName ?? "" });
  };

  const addTo = (
    match: { id: string; name: string },
    target: { collectionId: string; collectionName: string },
  ): Promise<boolean> =>
    // mutateAsync, not mutate: mutate's own callbacks only run for the
    // latest call, so a second add before the first finished lost the first.
    addCard
      .mutateAsync({ collectionId: target.collectionId, cardId: match.id })
      .then(() => {
        setAdded((list) => [...list, { cardId: match.id, name: match.name, ...target }]);
        setAddedName(match.name);
        saveLastCollectionId(target.collectionId);
        void utils.collection.cards.invalidate({ collectionId: target.collectionId });
        return true;
      })
      .catch(() => false); // addCard.error shows it

  const undo = () => {
    if (review) {
      editStaging((current) => unstageLast(current, runDeckRef.current));
      setAddedName(null);
      return;
    }
    const last = added[added.length - 1];
    if (!last) return;
    removeCard.mutate(
      { collectionId: last.collectionId, cardId: last.cardId },
      {
        onSuccess: () => {
          setAdded((list) => list.slice(0, -1));
          setAddedName(null);
          void utils.collection.cards.invalidate({ collectionId: last.collectionId });
        },
      },
    );
  };

  /**
   * Take one copy of a card back out, not just the last add: the latest copy
   * of it this session added, from the collection it went into. For fixing a
   * deck run's guess after more cards went in. Resolves true once it's out.
   */
  const remove = (cardId: string): Promise<boolean> => {
    if (review) {
      if (!staging.cards.some((card) => card.cardId === cardId)) return Promise.resolve(false);
      editStaging((current) => unstageLatest(current, cardId, runDeckRef.current));
      setAddedName(null);
      return Promise.resolve(true);
    }
    const entry = [...added].reverse().find((item) => item.cardId === cardId);
    if (!entry) return Promise.resolve(false);
    return removeCard
      .mutateAsync({ collectionId: entry.collectionId, cardId })
      .then(() => {
        setAdded((list) => {
          const index = list.lastIndexOf(entry);
          return index === -1 ? list : [...list.slice(0, index), ...list.slice(index + 1)];
        });
        setAddedName(null);
        void utils.collection.cards.invalidate({ collectionId: entry.collectionId });
        return true;
      })
      .catch(() => false); // removeCard.error shows it
  };

  return {
    review,
    staged: staging.cards,
    stagedDecks: staging.decks,
    committed,
    addAll,
    addingAll,
    addAllError,
    setRunDeck,
    /** A run's deck renamed (also after the run): Add all makes it with the new name. */
    renameRunDeck: (deck: StagedDeck) => editStaging((current) => upsertDeck(current, deck)),
    setFinish: (key: string, finish: string) => editStaging((current) => updateStaged(current, key, { finish })),
    setCommander: (key: string, on: boolean) => editStaging((current) => setStagedCommander(current, key, on)),
    swapStaged: (key: string, option: MatchOption) => editStaging((current) => swapStaged(current, key, option)),
    unstage: (key: string) => editStaging((current) => unstageKey(current, key, runDeckRef.current)),
    clearStaged: () => editStaging(() => EMPTY_STAGING),
    auth,
    signInUrl,
    collectionsQuery,
    collections,
    collectionId,
    chooseCollection,
    collection,
    collectionName,
    /** Where an add goes, for "Added X to ..." and "Add X to ...". */
    addsTo: review && collectionName !== null ? REVIEW_LIST_NAME : collectionName,
    added: review ? reviewAdded : added,
    addedName,
    setAddedName,
    clearAdded,
    add,
    undo,
    remove,
    // With review on, adds and undos are instant and can't fail; Add all has its own.
    adding: !review && (addCard.isLoading || createCollection.isLoading),
    addError: review ? null : (addCard.error?.message ?? createCollection.error?.message ?? null),
    undoing: !review && removeCard.isLoading,
    undoError: review ? null : (removeCard.error?.message ?? null),
  };
}

export type ScanCollection = ReturnType<typeof useScanCollection>;
