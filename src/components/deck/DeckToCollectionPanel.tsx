"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { iconButton } from "~/components/collection/ui";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import { api } from "~/utils/api";
import { type OwnershipEntry } from "~/utils/deck/ownership";
import {
  copiesIn,
  deckToCollectionRows,
  type DeckToCollectionEntry,
  type DeckToCollectionMode,
  type DeckToCollectionRow,
} from "~/utils/deck/toCollection";

type DeckToCollectionPanelProps = {
  deckName: string;
  cards: DeckToCollectionEntry[];
  /** Each deck card id's ownership entry; undefined while it loads. */
  ownership: ReadonlyMap<string, OwnershipEntry> | undefined;
  onClose: () => void;
  onAdded: (summary: { cards: number; collectionName: string }) => void;
};

const NEW_COLLECTION = "__new__";

const cardsLabel = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;
const rowKey = (row: DeckToCollectionRow) => `${row.cardId}\u0000${row.finish}`;

const field =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-300 dark:border-gray-700 dark:bg-gray-950 dark:text-white";

/**
 * Adds a deck's cards to one of your collections (issue 157): only the
 * copies you don't own yet, or every card in the deck. Shows the list first,
 * with a box per card to leave any out, then adds it in one go.
 */
export default function DeckToCollectionPanel({
  deckName,
  cards,
  ownership,
  onClose,
  onAdded,
}: DeckToCollectionPanelProps) {
  const id = useId();
  const utils = api.useUtils();
  const collections = api.collection.getAll.useQuery();

  const sorted = useMemo(
    () =>
      [...(collections.data ?? [])].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      ),
    [collections.data],
  );

  const [target, setTarget] = useState<string | null>(null);
  const [newName, setNewName] = useState("My Collection");
  const [mode, setMode] = useState<DeckToCollectionMode>("missing");
  const [left, setLeft] = useState<Set<string>>(new Set());

  // Starts on the collection changed last, or a new one when there are none.
  useEffect(() => {
    if (target !== null || !collections.data) return;
    setTarget(sorted[0]?.id ?? NEW_COLLECTION);
  }, [collections.data, sorted, target]);

  const missingRows = useMemo(
    () => (ownership ? deckToCollectionRows(cards, ownership, "missing") : []),
    [cards, ownership],
  );
  const allRows = useMemo(() => deckToCollectionRows(cards, new Map(), "all"), [cards]);
  const rows = mode === "missing" ? missingRows : allRows;
  const picked = rows.filter((row) => !left.has(rowKey(row)));
  const total = copiesIn(picked);

  // Once ownership loads and nothing is missing, "every card" is the useful pick.
  useEffect(() => {
    if (ownership && missingRows.length === 0) setMode("all");
  }, [ownership, missingRows.length]);

  const createCollection = api.collection.create.useMutation();
  const applyImport = api.collection.applyImport.useMutation();
  const busy = createCollection.isLoading || applyImport.isLoading;
  const error = createCollection.error ?? applyImport.error;

  const creating = target === NEW_COLLECTION;
  const targetName = creating
    ? newName.trim() || "My Collection"
    : sorted.find((collection) => collection.id === target)?.name ?? "My Collection";

  async function add() {
    if (!target || picked.length === 0) return;
    const collectionId = creating
      ? (await createCollection.mutateAsync({ name: targetName, cards: [] })).id
      : target;
    const result = await applyImport.mutateAsync({
      collectionId,
      rows: picked.map((row) => ({
        cardId: row.cardId,
        finish: row.finish,
        condition: "NM" as const,
        language: "en",
        quantity: row.quantity,
      })),
    });
    await Promise.all([utils.collection.invalidate(), utils.deck.ownership.invalidate()]);
    onAdded({ cards: result.cards, collectionName: targetName });
  }

  function toggle(row: DeckToCollectionRow) {
    setLeft((current) => {
      const next = new Set(current);
      const key = rowKey(row);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const missingCopies = copiesIn(missingRows);
  const allCopies = copiesIn(allRows);
  const modes: { mode: DeckToCollectionMode; label: string; hint: string; disabled: boolean }[] = [
    {
      mode: "missing",
      label: ownership ? `Only what I'm missing (${missingCopies})` : "Only what I'm missing",
      hint: !ownership
        ? "Checking what you own..."
        : missingCopies === 0
          ? "You already own every card in this deck."
          : "Copies you don't have in any collection yet, same as the need marks.",
      disabled: !ownership || missingCopies === 0,
    },
    {
      mode: "all",
      label: `Every card in the deck (${allCopies})`,
      hint: "Main deck and commander. The sideboard stays out.",
      disabled: allCopies === 0,
    },
  ];

  return (
    <section className={`${panel} flex flex-col gap-4`} aria-label="Add to a collection">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-xl font-semibold">Add to a collection</h2>
        <button type="button" className={iconButton} aria-label="Close add to collection" onClick={onClose}>
          &times;
        </button>
      </div>
      <p className={`text-sm ${mutedText}`}>
        Puts cards from {deckName.trim() ? `"${deckName.trim()}"` : "this deck"} into a collection. Counts add on to
        what&apos;s already there.
      </p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-collection`} className="text-sm font-semibold">
          Collection
        </label>
        <select
          id={`${id}-collection`}
          className={field}
          value={target ?? ""}
          disabled={collections.isLoading || busy}
          onChange={(e) => setTarget(e.target.value)}
        >
          {collections.isLoading && <option value="">Loading collections...</option>}
          {sorted.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name ?? "My Collection"}
            </option>
          ))}
          {!collections.isLoading && <option value={NEW_COLLECTION}>New collection...</option>}
        </select>
        {creating && (
          <>
            <label htmlFor={`${id}-name`} className="sr-only">
              New collection name
            </label>
            <input
              id={`${id}-name`}
              className={field}
              value={newName}
              maxLength={50}
              disabled={busy}
              onChange={(e) => setNewName(e.target.value)}
            />
          </>
        )}
        {collections.isError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            Couldn&apos;t load your collections.
          </p>
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Which cards?</legend>
        {modes.map((option) => (
          <label
            key={option.mode}
            className={`flex items-start gap-2 text-sm ${option.disabled ? "opacity-60" : ""}`}
          >
            <input
              type="radio"
              name={`${id}-mode`}
              value={option.mode}
              checked={mode === option.mode}
              disabled={option.disabled || busy}
              onChange={() => setMode(option.mode)}
              className="mt-0.5 accent-pink-600"
            />
            <span>
              <span className="font-medium">{option.label}</span>{" "}
              <span className={mutedText}>{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {rows.length > 0 && (
        <ul
          aria-label="Cards to add"
          className="flex max-h-72 flex-col divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800"
        >
          {rows.map((row) => (
            <li key={rowKey(row)}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-pink-50 dark:hover:bg-gray-900">
                <input
                  type="checkbox"
                  checked={!left.has(rowKey(row))}
                  disabled={busy}
                  onChange={() => toggle(row)}
                  className="accent-pink-600"
                />
                <span className="w-8 shrink-0 tabular-nums">{row.quantity}x</span>
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                {row.finish !== "nonfoil" && (
                  <span className="shrink-0 text-xs font-semibold uppercase text-pink-600 dark:text-pink-300">
                    {row.finish}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Couldn&apos;t add the cards: {error.message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${primaryAction} disabled:opacity-50`}
          disabled={total === 0 || !target || busy}
          onClick={() => void add().catch(() => undefined)}
        >
          {busy ? "Adding..." : total === 0 ? "Nothing to add" : `Add ${cardsLabel(total)} to ${targetName}`}
        </button>
        <button type="button" className={secondaryAction} disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}
