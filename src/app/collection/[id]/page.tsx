"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Button from "~/components/Button";
import { AffiliateDisclosure } from "~/components/BuyLinks";
import AddCardsPanel from "~/components/collection/AddCardsPanel";
import CollectionStats from "~/components/collection/CollectionStats";
import CollectionToolbar, { type View } from "~/components/collection/CollectionToolbar";
import EmptyCollection from "~/components/collection/EmptyCollection";
import RecentlyAdded from "~/components/collection/RecentlyAdded";
import { COLOR_SWATCH } from "~/components/collection/ui";
import CollectionCards from "~/components/CollectionCards";
import CollectionName from "~/components/CollectionName";
import CollectionValueChart from "~/components/CollectionValueChart";
import ExportMenu from "~/components/ExportMenu";
import { mutedText, primaryAction, secondaryAction } from "~/components/home/styles";
import ImportPanel, { type ImportSummary } from "~/components/ImportPanel";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { anyAffiliate } from "~/utils/buyLinks";
import {
  collectionStats,
  filterEntries,
  isSort,
  NO_FILTERS,
  ownedCounts,
  recentlyAdded,
  sortEntries,
  type Filters,
  type Sort,
} from "~/utils/collectionView";
import { typesIn } from "~/utils/deck/cardType";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { formatUsd, type Finish } from "~/utils/price";
import { collectionLabel, mutationErrorMessage } from "~/utils/toastMessages";
import { COLLECTION_STALE_TIME } from "~/utils/usePrefetchCollection";
import { useStoredState } from "~/utils/useStoredState";

const NO_RETRY_CODES = ["NOT_FOUND", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"];

// Retrying won't fix a missing or someone else's collection, so show that
// right away instead of after a few slow retries. Network blips still retry.
function shouldRetry(failureCount: number, error: { data?: { code?: string } | null }) {
  return !NO_RETRY_CODES.includes(error.data?.code ?? "") && failureCount < 3;
}

const isView = (value: unknown): value is View => value === "art" || value === "cards";

/** Foil and non-foil copies of one card side by side (issue 182). */
const splitFinishes = isFeatureEnabled("splitFinishes");

export default function Page() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const utils = api.useUtils();
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // Sort and view are remembered in this browser, for every collection.
  const [sort, setSort] = useStoredState<Sort>("collection:sort", "recent", isSort);
  const [view, setView] = useStoredState<View>("collection:view", "art", isView);

  // Both queries are keyed on the id from the URL rather than on each other's
  // results, so they start together on a reload or a client-side navigation,
  // and neither ever runs with an empty or undefined key.
  // The collections list and home page load both of these ahead of a click
  // (see usePrefetchCollection). staleTime keeps that data from being fetched
  // a second time on arrival; changes made here invalidate it right away.
  const collectionQuery = api.collection.byId.useQuery(
    { id },
    { enabled: id !== "", retry: shouldRetry, staleTime: COLLECTION_STALE_TIME },
  );
  const cardsQuery = api.collection.cards.useQuery(
    { collectionId: id },
    { enabled: id !== "", retry: shouldRetry, staleTime: COLLECTION_STALE_TIME },
  );

  // "?import=1" (from New collection's "Create and import") opens the import
  // panel straight away, then comes off the address so a reload doesn't.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("import") !== "1") return;
    setImporting(true);
    url.searchParams.delete("import");
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);

  const entries = cardsQuery.data;
  const stats = useMemo(() => collectionStats(entries ?? []), [entries]);
  const shown = useMemo(() => sortEntries(filterEntries(entries ?? [], filters), sort), [entries, filters, sort]);
  const types = useMemo(() => typesIn((entries ?? []).map(({ card }) => card.typeLine)), [entries]);
  const recent = useMemo(() => recentlyAdded(entries ?? []), [entries]);
  const owned = useMemo(() => ownedCounts(entries ?? []), [entries]);

  function refreshCollectionLists() {
    return Promise.all([
      utils.collection.getAll.invalidate(),
      utils.collection.getDeletedCollections.invalidate(),
    ]);
  }

  function refreshCards() {
    return Promise.all([
      utils.collection.cards.invalidate({ collectionId: id }),
      utils.collection.values.invalidate(),
      utils.collection.summaries.invalidate(),
    ]);
  }

  // Shows a count change straight away, then lets the refetch confirm it.
  // Without a finish (adding from search) the server picks the finish, so
  // nothing changes until the refetch.
  async function changeCachedCount(cardId: string, finish: Finish | undefined, change: number | "remove") {
    await utils.collection.cards.cancel({ collectionId: id });
    const previous = utils.collection.cards.getData({ collectionId: id });
    if (finish === undefined) return { previous };

    utils.collection.cards.setData({ collectionId: id }, (cards) =>
      cards?.flatMap((entry) => {
        if (entry.card.id !== cardId || entry.finish !== finish) return [entry];
        if (change === "remove") return [];
        const count = entry.count + change;
        return count > 0 ? [{ ...entry, count }] : [];
      }),
    );

    return { previous };
  }

  function rollback(context: { previous?: ReturnType<typeof utils.collection.cards.getData> } | undefined) {
    if (context?.previous) {
      utils.collection.cards.setData({ collectionId: id }, context.previous);
    }
  }

  const rename = api.collection.rename.useMutation({
    onSuccess: (updated) => {
      utils.collection.byId.setData({ id }, updated);
      void refreshCollectionLists();
    },
  });

  const addCard = api.collection.addCard.useMutation({
    onMutate: ({ cardId, finish }) => changeCachedCount(cardId, finish, 1),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshCards(),
  });

  const removeCard = api.collection.removeCard.useMutation({
    onMutate: ({ cardId, finish, all }) => changeCachedCount(cardId, finish ?? "nonfoil", all ? "remove" : -1),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshCards(),
  });

  // Merging into an existing entry or keeping the old spot is the server's
  // call, so this waits for the refetch instead of guessing.
  const setFinish = api.collection.setFinish.useMutation({
    onSettled: () => refreshCards(),
  });

  async function finishImport({ cards }: ImportSummary) {
    await refreshCards();
    setImporting(false);
    setImportMessage(`Added ${cards} ${cards === 1 ? "card" : "cards"}.`);
  }

  function openImport() {
    setImporting(true);
    setImportMessage(null);
    setAdding(false);
  }

  // Wait for the change to land and the lists to refresh before leaving, so
  // the page we go back to doesn't show stale collections. Callbacks live on
  // useMutation (not on mutate) so they still run after router.back()
  // unmounts this page, and the toast shows on the page we land on.
  function afterLifecycleChange(
    successMessage: (name: string | null) => string,
    action: string,
  ) {
    return {
      onSuccess: async (changed: { name: string | null }) => {
        toast.success(successMessage(changed.name));
        await refreshCollectionLists();
        router.back();
      },
      onError: (error: unknown) => {
        toast.error(mutationErrorMessage(action, error));
      },
    };
  }
  const softDelete = api.collection.softDelete.useMutation(
    afterLifecycleChange(
      (name) => `Deleted ${collectionLabel(name)}. You can recover it from Deleted Collections.`,
      "delete this collection",
    ),
  );
  const recover = api.collection.recover.useMutation(
    afterLifecycleChange((name) => `Recovered ${collectionLabel(name)}.`, "recover this collection"),
  );
  const destroy = api.collection.destroy.useMutation(
    afterLifecycleChange(
      (name) => `Permanently deleted ${collectionLabel(name)}.`,
      "permanently delete this collection",
    ),
  );

  if (collectionQuery.isError) {
    const notFound = collectionQuery.error?.data?.code === "NOT_FOUND";

    return (
      <div className="flex flex-col items-start gap-4 p-4">
        <p>{notFound ? "Collection not found." : "Couldn't load this collection."}</p>
        {notFound ? (
          <Link href="/collections" className={secondaryAction}>
            Back to your collections
          </Link>
        ) : (
          <Button type="button" onClick={() => void collectionQuery.refetch()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  const collection = collectionQuery.data;

  if (!collection) {
    return <p className="p-4">Loading collection...</p>;
  }

  const isDeleted = collection.deletedAt != null;
  const editable = !isDeleted;
  const lifecyclePending = softDelete.isLoading || recover.isLoading || destroy.isLoading;
  // Rename errors show next to the name field, and delete, recover and
  // permanent delete errors show as toasts, so they aren't repeated here.
  const actionError = addCard.error ?? removeCard.error ?? setFinish.error;
  const empty = entries !== undefined && entries.length === 0;
  const colors = (["W", "U", "B", "R", "G"] as const).filter((color) => stats.colors[color] > 0);

  return (
    <div className={`flex flex-col gap-6 ${adding ? "pb-[70vh] lg:pb-0" : ""}`}>
      <header className="sticky top-0 z-30 -mx-4 flex flex-col gap-3 border-b border-gray-200 bg-white/95 px-4 py-3 backdrop-blur lg:flex-row lg:items-center lg:justify-between lg:gap-6 dark:border-gray-800 dark:bg-gray-900/95">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link href="/collections" className={`text-xs font-semibold ${mutedText} hover:text-pink-600`}>
            &larr; Your collections
          </Link>
          <CollectionName
            name={collection.name ?? ""}
            editable={editable}
            onSave={(name) => rename.mutateAsync({ id: collection.id, name })}
          />
          {entries && entries.length > 0 && (
            <p className={`flex flex-wrap items-center gap-x-2 text-sm ${mutedText}`}>
              <span>
                {stats.cards.toLocaleString("en-US")} {stats.cards === 1 ? "card" : "cards"}
              </span>
              <span aria-hidden>·</span>
              <span className="font-semibold text-gray-900 dark:text-white">{formatUsd(stats.totalCents)}</span>
              {colors.length > 0 && (
                <span className="inline-flex gap-1" aria-label={`Colors: ${colors.join(", ")}`}>
                  {colors.map((color) => (
                    <span key={color} className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} />
                  ))}
                </span>
              )}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {editable && (
            <>
              <button
                type="button"
                className={primaryAction}
                aria-expanded={importing}
                onClick={() => (importing ? setImporting(false) : openImport())}
              >
                Import
                <span className="sr-only"> from Moxfield, Archidekt, ManaBox or Deckbox</span>
              </button>
              <button
                type="button"
                className={secondaryAction}
                aria-expanded={adding}
                onClick={() => {
                  setAdding((current) => !current);
                  setImporting(false);
                }}
              >
                Add cards
              </button>
              <Link href={`/scan?collection=${encodeURIComponent(collection.id)}`} className={secondaryAction}>
                Scan
              </Link>
            </>
          )}
          <ExportMenu collectionId={collection.id} />
          {editable && (
            <div className="relative">
              <button
                type="button"
                className={`${secondaryAction} px-3`}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-label="More actions"
                onClick={() => setMoreOpen((current) => !current)}
              >
                &middot;&middot;&middot;
              </button>
              {moreOpen && (
                <ul
                  role="menu"
                  className="absolute right-0 z-40 mt-2 flex min-w-max flex-col rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-800 dark:bg-gray-950"
                >
                  <li role="none">
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full px-4 py-2 text-left text-red-600 hover:bg-gray-100 disabled:opacity-50 dark:text-red-400 dark:hover:bg-gray-900"
                      disabled={lifecyclePending}
                      onClick={() => softDelete.mutate({ collectionId: collection.id })}
                    >
                      Delete collection
                    </button>
                  </li>
                </ul>
              )}
            </div>
          )}
        </div>
      </header>

      {isDeleted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
          <p>This collection is deleted. Recover it to make changes.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryAction}
              disabled={lifecyclePending}
              onClick={() => recover.mutate({ collectionId: collection.id })}
            >
              Recover
            </button>
            <button
              type="button"
              className={secondaryAction}
              disabled={lifecyclePending}
              onClick={() => destroy.mutate({ collectionId: collection.id })}
            >
              Delete Permanently
            </button>
          </div>
        </div>
      )}

      {importing && editable && (
        <ImportPanel
          collectionId={collection.id}
          onClose={() => setImporting(false)}
          onImported={finishImport}
        />
      )}

      {importMessage && (
        <p role="status" className="font-semibold text-green-700 dark:text-green-400">
          {importMessage}
        </p>
      )}

      {actionError && (
        <p role="alert" className="text-red-600 dark:text-red-500">
          Something went wrong: {actionError.message}
        </p>
      )}

      {cardsQuery.isError ? (
        <div className="flex items-center gap-4">
          <p>Couldn&apos;t load the cards in this collection.</p>
          <Button type="button" onClick={() => void cardsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : !entries ? (
        <p>Loading cards...</p>
      ) : (
        <div className={adding ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start" : ""}>
          <div className="flex min-w-0 flex-col gap-6">
            {empty ? (
              editable ? (
                !importing && (
                  <EmptyCollection collectionId={collection.id} onImport={openImport} onAdd={() => setAdding(true)} />
                )
              ) : (
                <p className={mutedText}>No cards in this collection.</p>
              )
            ) : (
              <>
                <CollectionStats
                  stats={stats}
                  chart={<CollectionValueChart collectionId={collection.id} totalCents={stats.totalCents} />}
                />
                <RecentlyAdded entries={recent} />
                <section aria-label="Cards" className="flex flex-col gap-4">
                  <h2 className="sr-only">Cards</h2>
                  <CollectionToolbar
                    filters={filters}
                    onFiltersChange={setFilters}
                    sort={sort}
                    onSortChange={setSort}
                    types={types}
                    view={view}
                    onViewChange={setView}
                    shown={shown.length}
                    total={entries.length}
                  />
                  {/* One line above the grid, so it's read before any store link. */}
                  {entries.some(({ buyLinks }) => anyAffiliate(buyLinks)) && <AffiliateDisclosure />}
                  <CollectionCards
                    cards={shown}
                    view={view}
                    editable={editable}
                    disabled={setFinish.isLoading}
                    onIncrement={(cardId, finish) => addCard.mutate({ collectionId: collection.id, cardId, finish })}
                    onDecrement={(cardId, finish) => removeCard.mutate({ collectionId: collection.id, cardId, finish })}
                    onRemove={(cardId, finish) =>
                      removeCard.mutate({ collectionId: collection.id, cardId, finish, all: true })
                    }
                    onChangeFinish={(cardId, from, to) =>
                      setFinish.mutate({ collectionId: collection.id, cardId, from, to })
                    }
                    {...(splitFinishes ? {
                      onAddFinish: (cardId: string, finish: Finish) =>
                        addCard.mutate({ collectionId: collection.id, cardId, finish, keepPlace: true }),
                      onSplitOne: (cardId: string, from: Finish, to: Finish) =>
                        setFinish.mutate({ collectionId: collection.id, cardId, from, to, count: 1 }),
                    } : {})}
                  />
                </section>
              </>
            )}
          </div>
          {adding && editable && (
            <AddCardsPanel
              collectionId={collection.id}
              owned={owned}
              onAdd={(cardId, finish) => addCard.mutate({ collectionId: collection.id, cardId, finish })}
              onClose={() => setAdding(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}
