"use client";

import { useMemo, useState } from "react";
import { api } from "~/utils/api";
import { type Finish } from "~/utils/price";

/** The select value for "make a new collection". */
export const NEW_COLLECTION = "__new__";
export const NEW_COLLECTION_NAME = "My Collection";

export type CollectionAddRow = { cardId: string; finish: Finish; quantity: number };

/**
 * The collection a deck page adds cards to (issue 157): the one changed last
 * until you pick another, or a new one when you have none. Shared by the
 * one-tap need counts and the "Add to collection" panel.
 */
export function useCollectionTarget(enabled: boolean) {
  const utils = api.useUtils();
  const collections = api.collection.getAll.useQuery(undefined, { enabled });
  const sorted = useMemo(
    () =>
      [...(collections.data ?? [])].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      ),
    [collections.data],
  );

  const [chosen, setChosen] = useState<string | null>(null);
  const known = chosen === NEW_COLLECTION || sorted.some((collection) => collection.id === chosen);
  const target = known ? chosen : collections.data ? (sorted[0]?.id ?? NEW_COLLECTION) : null;
  const nameOf = (id: string | null, newName = NEW_COLLECTION_NAME) =>
    id === NEW_COLLECTION
      ? newName.trim() || NEW_COLLECTION_NAME
      : (sorted.find((collection) => collection.id === id)?.name ?? NEW_COLLECTION_NAME);

  const createCollection = api.collection.create.useMutation();
  const applyImport = api.collection.applyImport.useMutation();

  /** Adds the rows as near-mint English copies, making the collection first if it's new. */
  async function add(collection: string, rows: CollectionAddRow[], newName = NEW_COLLECTION_NAME) {
    const collectionName = nameOf(collection, newName);
    const collectionId =
      collection === NEW_COLLECTION
        ? (await createCollection.mutateAsync({ name: collectionName, cards: [] })).id
        : collection;
    const result = await applyImport.mutateAsync({
      collectionId,
      rows: rows.map((row) => ({
        cardId: row.cardId,
        finish: row.finish,
        condition: "NM" as const,
        language: "en",
        quantity: row.quantity,
      })),
    });
    await Promise.all([utils.collection.invalidate(), utils.deck.ownership.invalidate()]);
    // A new collection becomes the target, so the next tap doesn't make another.
    if (collection === NEW_COLLECTION) setChosen(collectionId);
    else if (chosen !== collection) setChosen(collection);
    return { cards: result.cards, collectionId, collectionName };
  }

  return {
    collections: sorted,
    loading: collections.isLoading,
    loadError: collections.isError,
    target,
    targetName: nameOf(target),
    setTarget: setChosen,
    nameOf,
    add,
    busy: createCollection.isLoading || applyImport.isLoading,
    error: createCollection.error ?? applyImport.error,
  };
}

export type CollectionTarget = ReturnType<typeof useCollectionTarget>;
