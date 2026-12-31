"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Spinner from "~/components/Spinner";
import ActionSheet, { type SheetGroup } from "~/components/deck/ActionSheet";
import { AddToCollectionIcon, CopyIcon, FileIcon, ImportIcon, TrashIcon } from "~/components/deck/actionIcons";
import { COLOR_SWATCH } from "~/components/collection/ui";
import DeckAddPanel from "~/components/deck/DeckAddPanel";
import CardDrawer, { type ManagedCard } from "~/components/deck/CardDrawer";
import DeckCardList from "~/components/deck/DeckCardList";
import DeckCombos from "~/components/deck/DeckCombos";
import DeckName, { DeckFormatSelect } from "~/components/deck/DeckName";
import DeckNotes from "~/components/deck/DeckNotes";
import DeckSharePanel from "~/components/deck/DeckSharePanel";
import DeckExportMenu, { DECK_EXPORT_OPTIONS, useDeckExport } from "~/components/deck/DeckExportMenu";
import DeckImportPanel from "~/components/deck/DeckImportPanel";
import DeckStats from "~/components/deck/DeckStats";
import DeckToCollectionPanel from "~/components/deck/DeckToCollectionPanel";
import MissingCardsBar from "~/components/deck/MissingCardsBar";
import { useCollectionTarget } from "~/components/deck/useCollectionTarget";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import { ShareIcon } from "~/components/share/ShareIcons";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import {
  checkDeck,
  formatHasSideboard,
  toDeckCheckCard,
  type DeckBoard,
  type DeckFormat,
} from "~/utils/deck/checkDeck";
import { addTargetsFor, boardsFor, deckCardView, deckSummary } from "~/utils/deck/deckCardView";
import { copiesCaveat, type OwnershipEntry } from "~/utils/deck/ownership";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { useKeepTappedInPlace } from "~/utils/useKeepTappedInPlace";
import { formatUsd, type Finish } from "~/utils/price";
import { mutationErrorMessage } from "~/utils/toastMessages";

const NO_RETRY_CODES = ["NOT_FOUND", "FORBIDDEN", "UNAUTHORIZED", "BAD_REQUEST"];

// Retrying won't fix a missing or someone else's deck, so show that right
// away instead of after a few slow retries. Network blips still retry.
function shouldRetry(failureCount: number, error: { data?: { code?: string } | null }) {
  return !NO_RETRY_CODES.includes(error.data?.code ?? "") && failureCount < 3;
}

/** How a deck is named in a toast. */
function deckLabel(name: string | null | undefined) {
  const trimmed = name?.trim();
  return trimmed ? `"${trimmed}"` : "your deck";
}

const PROBLEMS_ID = "deck-problems";


export default function DeckPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const utils = api.useUtils();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The phone's More sheet; wider screens show its actions as buttons.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toCollection, setToCollection] = useState(false);
  const [sharing, setSharing] = useState(false);

  // "?import=1" (from New deck's "Create and import") opens the import
  // panel straight away, then comes off the address so a reload doesn't.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("import") !== "1") return;
    setImporting(true);
    url.searchParams.delete("import");
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);

  // Both queries are keyed on the id from the URL, so they start together.
  const deckQuery = api.deck.getById.useQuery({ id }, { enabled: id !== "", retry: shouldRetry });
  const ownershipQuery = api.deck.ownership.useQuery(
    { deckId: id },
    { enabled: id !== "", retry: shouldRetry },
  );

  function refreshDeck() {
    return Promise.all([
      utils.deck.getById.invalidate({ id }),
      utils.deck.ownership.invalidate({ deckId: id }),
      utils.deck.getAll.invalidate(),
      utils.copies.deckRows.invalidate({ deckId: id }),
    ]);
  }

  type CachedDeck = ReturnType<typeof utils.deck.getById.getData>;

  // Shows a change straight away, then lets the refetch confirm it.
  async function changeCache(change: (deck: NonNullable<CachedDeck>) => NonNullable<CachedDeck>) {
    await utils.deck.getById.cancel({ id });
    const previous = utils.deck.getById.getData({ id });
    utils.deck.getById.setData({ id }, (deck) => deck && change(deck));
    return { previous };
  }

  function changeCachedCount(cardId: string, board: DeckBoard, by: number) {
    return changeCache((deck) => ({
      ...deck,
      cards: deck.cards.flatMap((entry) => {
        if (entry.card.id !== cardId || entry.board !== board) return [entry];
        const count = entry.count + by;
        return count > 0 ? [{ ...entry, count }] : [];
      }),
    }));
  }

  function moveCached(cardId: string, from: DeckBoard, to: DeckBoard) {
    return changeCache((deck) => {
      const source = deck.cards.find((entry) => entry.card.id === cardId && entry.board === from);
      if (!source || from === to) return deck;
      const target = deck.cards.find((entry) => entry.card.id === cardId && entry.board === to);
      const rest = deck.cards.filter((entry) => entry !== source);
      return {
        ...deck,
        cards: target
          ? rest.map((entry) => (entry === target ? { ...entry, count: entry.count + source.count } : entry))
          : [...rest, { ...source, board: to }],
      };
    });
  }

  function setCachedProxies(cardId: string, board: DeckBoard, proxies: number) {
    return changeCache((deck) => ({
      ...deck,
      cards: deck.cards.map((entry) =>
        entry.card.id === cardId && entry.board === board
          ? { ...entry, proxies: Math.max(0, Math.min(proxies, entry.count)) }
          : entry,
      ),
    }));
  }

  function setCachedFinish(cardId: string, board: DeckBoard, finish: Finish) {
    return changeCache((deck) => ({
      ...deck,
      cards: deck.cards.map((entry) =>
        entry.card.id === cardId && entry.board === board ? { ...entry, finish } : entry,
      ),
    }));
  }

  function rollback(context: { previous?: CachedDeck } | undefined) {
    if (context?.previous) {
      utils.deck.getById.setData({ id }, context.previous);
    }
  }

  function keepDeckFields(updated: { id: string }) {
    utils.deck.getById.setData({ id }, (deck) => deck && { ...deck, ...updated });
    void utils.deck.getAll.invalidate();
  }

  const rename = api.deck.rename.useMutation({ onSuccess: keepDeckFields });
  const setFormat = api.deck.setFormat.useMutation({ onSuccess: keepDeckFields });
  const setDescription = api.deck.setDescription.useMutation({ onSuccess: keepDeckFields });
  const setShared = api.deck.setSharing.useMutation({
    onSuccess: keepDeckFields,
    onError: (error) => toast.error(mutationErrorMessage("change sharing on this deck", error)),
  });

  const addCard = api.deck.addCard.useMutation({
    onMutate: ({ cardId, board }) => changeCachedCount(cardId, board ?? "main", 1),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshDeck(),
  });

  const removeCard = api.deck.removeCard.useMutation({
    onMutate: ({ cardId, board }) => changeCachedCount(cardId, board ?? "main", -1),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshDeck(),
  });

  const moveCard = api.deck.moveCard.useMutation({
    onMutate: ({ cardId, from, to }) => moveCached(cardId, from, to),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshDeck(),
  });

  const setFinish = api.deck.setFinish.useMutation({
    onMutate: ({ cardId, board, finish }) => setCachedFinish(cardId, board ?? "main", finish),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => utils.deck.getById.invalidate({ id }),
  });
  const setProxies = api.deck.setProxies.useMutation({
    onMutate: ({ cardId, board, proxies }) => setCachedProxies(cardId, board ?? "main", proxies),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => refreshDeck(),
  });
  // Swaps a card to the printing you own (Mat, PR 172).
  const switchPrinting = api.deck.switchPrinting.useMutation({
    onSuccess: () => toast.success("Switched to your printing"),
    onError: (error) => toast.error(mutationErrorMessage("switch that card's printing", error)),
    onSettled: () => refreshDeck(),
  });
  const setBuilt = api.deck.setBuilt.useMutation({
    onMutate: async ({ built }) => changeCache((deck) => ({ ...deck, built })),
    onError: (_error, _input, context) => rollback(context),
    onSettled: () => Promise.all([utils.deck.getById.invalidate({ id }), utils.deck.getAll.invalidate()]),
  });
  // Copies you own and where they are (built decks, proxies): behind a flag
  // until Mat turns it on in production.
  const deckCopies = isFeatureEnabled("deckCopies");
  // Real copies (issue 206, step 2): the owned pill opens the Manage drawer.
  const copyTracking = isFeatureEnabled("copyTracking");
  // The drawer's count for every row, so the pill and its Add amount match
  // the drawer (Mat, Dec 31): a copy used by another board isn't counted twice.
  const rowSlotsQuery = api.copies.deckRows.useQuery(
    { deckId: id },
    { enabled: copyTracking && id !== "" && deckQuery.data?.isOwner === true, retry: shouldRetry },
  );
  const rowSlots = useMemo(
    () => new Map((rowSlotsQuery.data ?? []).map((row) => [`${row.cardId}|${row.board}`, row])),
    [rowSlotsQuery.data],
  );
  // Anything that changes what you own (the add panel, +1, the drawer) refetches
  // ownership; the drawer's count follows it.
  const ownershipUpdatedAt = ownershipQuery.dataUpdatedAt;
  useEffect(() => {
    if (copyTracking && ownershipUpdatedAt > 0) void utils.copies.deckRows.invalidate({ deckId: id });
  }, [copyTracking, ownershipUpdatedAt, id, utils]);
  const slotsFor = useMemo(
    () => (rowSlotsQuery.data ? (cardId: string, board: DeckBoard) => rowSlots.get(`${cardId}|${board}`) : undefined),
    [rowSlotsQuery.data, rowSlots],
  );
  const [managing, setManaging] = useState<ManagedCard | null>(null);
  // The managed card's row as the deck has it now, so the drawer follows -1 and +1.
  const managingEntry = managing
    ? deckQuery.data?.cards.find((entry) => entry.card.id === managing.cardId && entry.board === managing.board)
    : undefined;
  const deckSaving =
    addCard.isLoading ||
    removeCard.isLoading ||
    moveCard.isLoading ||
    setProxies.isLoading ||
    switchPrinting.isLoading ||
    deckQuery.isFetching;
  // Taken out of the deck entirely: nothing left to manage.
  useEffect(() => {
    if (managing && deckQuery.data && !managingEntry && !deckSaving) setManaging(null);
  }, [managing, managingEntry, deckSaving, deckQuery.data]);
  // Taps in the card list stay put on a phone while the counts above them change.
  const [cardsSection, setCardsSection] = useState<HTMLElement | null>(null);
  // The missing-cards bar stays once it's shown on this deck, so getting the
  // last missing card doesn't pull the list up on a phone (Mat, PR 172).
  const [missingBarFor, setMissingBarFor] = useState<string | null>(null);
  const missingNow = ownershipQuery.data?.totals.missing ?? 0;
  useEffect(() => {
    if (missingNow > 0) setMissingBarFor(id);
  }, [missingNow, id]);
  const missingBarShown = missingBarFor === id;
  useKeepTappedInPlace(cardsSection, deckCopies);
  // Foil marks are behind a flag until Mat turns them on in production.
  const deckFoil = isFeatureEnabled("deckFoil");
  // Adding the deck's cards to a collection (issue 157), same deal.
  const deckToCollection = isFeatureEnabled("deckToCollection");
  const collectionTarget = useCollectionTarget(
    deckToCollection && deckQuery.data?.isOwner === true && ownershipQuery.isSuccess,
  );
  // "+1" on a card you own enough of (issue 198, Reid), same deal.
  const deckAddCopies = deckToCollection && isFeatureEnabled("deckAddCopies");
  const [addingMissing, setAddingMissing] = useState<ReadonlySet<string>>(new Set());

  // A need count's one tap: the copies you're short of go to the picked collection.
  async function addMissing(card: { cardId: string; name: string; finish: Finish; quantity: number }): Promise<boolean> {
    const target = collectionTarget.target;
    if (!target) return false;
    setAddingMissing((current) => new Set(current).add(card.cardId));
    try {
      const { collectionName } = await collectionTarget.add(target, [card]);
      toast.success(`Added ${card.quantity} ${card.name} to ${collectionName}.`);
      void utils.copies.deckRows.invalidate({ deckId: id });
      return true;
    } catch (error) {
      toast.error(mutationErrorMessage(`add ${card.name} to your collection`, error));
      return false;
    } finally {
      setAddingMissing((current) => {
        const next = new Set(current);
        next.delete(card.cardId);
        return next;
      });
    }
  }
  // Combos and synergy picks (issue 160), same.
  const deckCombos = isFeatureEnabled("deckCombos");
  // Sharing a deck with friends (issue 176), same.
  const deckSharing = isFeatureEnabled("deckSharing");

  // Marks every deck query stale without refetching, so this page doesn't
  // reload itself on the way out (a destroyed deck would 404), while the
  // decks page and its deleted list load fresh when they mount.
  async function leaveForDecks() {
    await utils.deck.invalidate(undefined, { refetchType: "none" });
    router.push("/decks");
  }

  // Callbacks live on useMutation (not on mutate) so they still run after
  // the page moves on, and the toast shows on the page we land on.
  const softDelete = api.deck.softDelete.useMutation({
    onSuccess: async (deleted) => {
      toast.success(`Deleted ${deckLabel(deleted.name)}. You can recover it from Deleted decks.`);
      await leaveForDecks();
    },
    onError: (error) => toast.error(mutationErrorMessage("delete this deck", error)),
  });

  const recover = api.deck.recover.useMutation({
    onSuccess: async (recovered) => {
      toast.success(`Recovered ${deckLabel(recovered.name)}.`);
      await utils.deck.invalidate();
    },
    onError: (error) => toast.error(mutationErrorMessage("recover this deck", error)),
  });

  const destroy = api.deck.destroy.useMutation({
    onSuccess: async (destroyed) => {
      toast.success(`Permanently deleted ${deckLabel(destroyed.name)}.`);
      await leaveForDecks();
    },
    onError: (error) => toast.error(mutationErrorMessage("permanently delete this deck", error)),
  });

  const deck = deckQuery.data;
  const deckExport = useDeckExport(id, deck?.name ?? "");

  const problems = useMemo(
    () =>
      deck
        ? checkDeck(
            deck.format,
            deck.cards.map(({ card, count, board }) => toDeckCheckCard(card, count, board)),
          )
        : [],
    [deck],
  );

  const summary = useMemo(
    () => deckSummary((deck?.cards ?? []).map(({ card, count, board }) => ({ view: deckCardView(card), count, board }))),
    [deck],
  );

  const ownershipByCardId = useMemo(() => {
    const byCardId = new Map<string, OwnershipEntry>();
    for (const entry of ownershipQuery.data?.cards ?? []) {
      for (const cardId of entry.cardIds) byCardId.set(cardId, entry);
    }
    return byCardId;
  }, [ownershipQuery.data]);

  // Changes whenever a card goes in or out of the deck or the commander, so
  // the combos panel asks again. The sideboard doesn't count.
  const listKey = useMemo(() => {
    const keys = (deck?.cards ?? [])
      .filter(({ board }) => board !== "side")
      .map(({ card, board }) => `${board}:${card.id}`)
      .sort();
    let hash = 5381;
    for (const ch of keys.join("|")) hash = ((hash * 33) ^ ch.charCodeAt(0)) >>> 0;
    return `${keys.length}-${hash.toString(36)}`;
  }, [deck]);

  // Copies of each printing on any board, for the add panel's "In deck N".
  const inDeck = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { card, count } of deck?.cards ?? []) counts.set(card.id, (counts.get(card.id) ?? 0) + count);
    return counts;
  }, [deck]);

  if (deckQuery.isError) {
    const notFound = deckQuery.error?.data?.code === "NOT_FOUND";

    return (
      <div className="flex flex-col items-start gap-4 p-4">
        <p>{notFound ? "Deck not found." : "Couldn't load this deck."}</p>
        {notFound ? (
          <Link href="/decks" className={secondaryAction}>
            Back to your decks
          </Link>
        ) : (
          <button type="button" className={secondaryAction} onClick={() => void deckQuery.refetch()}>
            Try again
          </button>
        )}
      </div>
    );
  }

  if (!deck) {
    return <Spinner label="Loading deck" />;
  }

  const isDeleted = deck.deletedAt != null;
  // A deck shared with you (issue 176) is look, don't touch. The server
  // refuses changes from anyone but the owner too.
  const isOwner = deck.isOwner;
  const editable = isOwner && !isDeleted;
  const canShare = deckSharing && editable;
  const canAddToCollection = deckToCollection && isOwner;
  const empty = deck.cards.length === 0;
  const lifecyclePending = softDelete.isLoading || recover.isLoading || destroy.isLoading;
  const boards = boardsFor(
    deck.format,
    deck.cards.map(({ board }) => board),
  );
  const owned = ownershipQuery.data?.totals;
  // Name and notes errors show next to their fields, and delete, recover and
  // permanent delete errors show as toasts, so they aren't repeated here.
  const actionError =
    addCard.error ?? removeCard.error ?? moveCard.error ?? setFinish.error ?? setProxies.error ?? setBuilt.error ?? setFormat.error;

  function openImport() {
    setImporting(true);
    setAdding(false);
    setToCollection(false);
    setSharing(false);
  }

  function openAdd() {
    setAdding(true);
    setImporting(false);
    setToCollection(false);
    setSharing(false);
  }

  function openToCollection() {
    setToCollection(true);
    setImporting(false);
    setAdding(false);
    setSharing(false);
  }

  function openSharing() {
    setSharing(true);
    setAdding(false);
    setImporting(false);
    setToCollection(false);
  }

  // Everything the wide header has besides Add cards. Something new up there
  // goes in here too, or phones can't reach it.
  const sheetGroups: SheetGroup[] = [
    {
      actions: [
        {
          label: "Import a deck list",
          icon: <ImportIcon />,
          onSelect: () => (importing ? setImporting(false) : openImport()),
        },
        ...(canShare
          ? [
              {
                label: "Share",
                icon: <ShareIcon />,
                status: deck.shareEnabled ? "On" : undefined,
                onSelect: () => (sharing ? setSharing(false) : openSharing()),
              },
            ]
          : []),
        ...(!empty && canAddToCollection
          ? [
              {
                label: "Add to collection",
                icon: <AddToCollectionIcon />,
                onSelect: () => (toCollection ? setToCollection(false) : openToCollection()),
              },
            ]
          : []),
      ],
    },
    {
      heading: "Export",
      actions: empty
        ? []
        : DECK_EXPORT_OPTIONS.map((option) => ({
            label: option.label,
            icon: option.action === "copy" ? <CopyIcon /> : <FileIcon />,
            disabled: deckExport.pending,
            onSelect: () => void deckExport.run(option),
          })),
    },
    {
      actions: [
        {
          label: "Delete deck",
          icon: <TrashIcon />,
          danger: true,
          disabled: lifecyclePending,
          onSelect: () => softDelete.mutate({ deckId: deck.id }),
        },
      ],
    },
  ];

  return (
    <div className={`flex flex-col gap-6 ${adding ? "pb-[70vh] lg:pb-0" : ""}`}>
      <header className="z-30 -mx-4 flex flex-col gap-5 border-b border-gray-200 bg-white/95 px-4 pb-5 pt-3 backdrop-blur sm:gap-3 sm:pb-3 lg:sticky lg:top-0 lg:flex-row lg:items-center lg:justify-between lg:gap-6 dark:border-gray-800 dark:bg-gray-900/95">
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-1">
          <Link href="/decks" className={`text-xs font-semibold ${mutedText} hover:text-pink-600`}>
            &larr; Your decks
          </Link>
          {!isOwner && (
            <p className="text-sm font-semibold text-pink-700 dark:text-pink-300">
              {deck.ownerName ? `${deck.ownerName} shared this deck with you.` : "This deck was shared with you."} Look all
              you like, it&apos;s read only.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-y-2">
            {/* On a phone the name gets a line to itself. */}
            <div className="w-full min-w-0 sm:contents">
              <DeckName
                name={deck.name}
                editable={editable}
                onSave={(name) => rename.mutateAsync({ id: deck.id, name })}
              />
            </div>
            <DeckFormatSelect
              value={deck.format}
              disabled={!editable || setFormat.isLoading}
              onChange={(format: DeckFormat) => setFormat.mutate({ id: deck.id, format })}
            />
            {deckCopies && (
              <label
                className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold"
                title="Put together with real cards. Its copies show as taken on your other decks."
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-pink-600"
                  checked={deck.built}
                  disabled={!editable || setBuilt.isLoading}
                  onChange={(e) => setBuilt.mutate({ id: deck.id, built: e.target.checked })}
                />
                Built
              </label>
            )}
          </div>
          {/* Each line keeps one height as counts change, so adding a card or a proxy on a phone
              doesn't push the page under your thumb. A long line scrolls sideways instead of wrapping. */}
          {!empty && (
            <p
              data-testid="deck-stats"
              className={`flex flex-nowrap items-center gap-x-2 overflow-x-auto whitespace-nowrap text-sm tabular-nums [scrollbar-width:none] ${mutedText}`}
            >
              <span>
                {summary.cards.toLocaleString("en-US")} {summary.cards === 1 ? "card" : "cards"}
                {summary.sideboard > 0 &&
                  (formatHasSideboard(deck.format)
                    ? ` + ${summary.sideboard} on the side`
                    : ` + ${summary.sideboard} outside the deck`)}
              </span>
              <span aria-hidden>·</span>
              <span
                className="font-semibold text-gray-900 dark:text-white"
                title={summary.unpriced > 0 ? `${summary.unpriced} without a price` : undefined}
              >
                {formatUsd(summary.totalCents)}
              </span>
              {summary.colors.length > 0 && (
                <span className="inline-flex gap-1" aria-label={`Colors: ${summary.colors.join(", ")}`}>
                  {summary.colors.map((color) => (
                    <span key={color} className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} />
                  ))}
                </span>
              )}
              <button
                type="button"
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  problems.length === 0
                    ? "bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
                }`}
                onClick={() => document.getElementById(PROBLEMS_ID)?.scrollIntoView({ behavior: "smooth" })}
              >
                {problems.length === 0
                  ? "Legal"
                  : `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`}
              </button>
              {!deckCopies && owned && owned.needed > 0 && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                    owned.missing === 0
                      ? "bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400"
                      : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  Own {owned.owned} of {owned.needed}
                </span>
              )}
            </p>
          )}
          {!empty && deckCopies && (
            // Always there, even before counts load, so it never appears under the stats and shoves the cards down.
            <p
              data-testid="deck-copies-line"
              className={`flex min-h-[1.5rem] min-w-0 flex-nowrap items-center gap-x-2 text-sm tabular-nums ${mutedText}`}
            >
              {owned && owned.needed > 0 && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                    owned.missing === 0
                      ? "bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400"
                      : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  Own {owned.owned} of {owned.needed}
                </span>
              )}
              {owned && (owned.proxies > 0 || owned.inOtherDecks > 0) && (
                <span className="min-w-0 truncate text-xs" title={copiesCaveat(owned.proxies, owned.inOtherDecks)}>
                  {copiesCaveat(owned.proxies, owned.inOtherDecks)}
                </span>
              )}
            </p>
          )}
        </div>

        {/* Phones: the one thing you do most, and the rest behind More (docs/adr/0002). */}
        {editable && (
          <div data-testid="deck-actions-phone" className="flex items-center gap-3 sm:hidden">
            <button
              type="button"
              className={`${primaryAction} min-h-[3rem] flex-1`}
              aria-expanded={adding}
              onClick={() => (adding ? setAdding(false) : openAdd())}
            >
              Add cards
            </button>
            <button
              type="button"
              className={`${secondaryAction} min-h-[3rem]`}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label="More actions"
              onClick={() => setSheetOpen(true)}
            >
              More
            </button>
          </div>
        )}

        <div
          data-testid="deck-actions"
          className={`${editable ? "hidden sm:flex" : "flex"} shrink-0 flex-wrap items-center gap-2`}
        >
          {editable && (
            <>
              <button
                type="button"
                className={secondaryAction}
                aria-expanded={adding}
                onClick={() => (adding ? setAdding(false) : openAdd())}
              >
                Add cards
              </button>
              <button
                type="button"
                className={primaryAction}
                aria-label="Import a deck list"
                aria-expanded={importing}
                onClick={() => (importing ? setImporting(false) : openImport())}
              >
                Import
              </button>
            </>
          )}
          {canShare && (
            <button
              type="button"
              className={secondaryAction}
              aria-expanded={sharing}
              onClick={() => (sharing ? setSharing(false) : openSharing())}
            >
              {deck.shareEnabled ? "Shared" : "Share"}
            </button>
          )}
          {!empty && canAddToCollection && (
            <button
              type="button"
              className={secondaryAction}
              aria-expanded={toCollection}
              onClick={() => (toCollection ? setToCollection(false) : openToCollection())}
            >
              Add to collection
            </button>
          )}
          {!empty && <DeckExportMenu deckId={deck.id} deckName={deck.name} />}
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
                      onClick={() => {
                        setMoreOpen(false);
                        softDelete.mutate({ deckId: deck.id });
                      }}
                    >
                      Delete deck
                    </button>
                  </li>
                </ul>
              )}
            </div>
          )}
        </div>
      </header>

      {sheetOpen && editable && (
        <ActionSheet label="More actions" title={deck.name} groups={sheetGroups} onClose={() => setSheetOpen(false)} />
      )}

      {isDeleted && isOwner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
          <p>This deck is deleted. Recover it to make changes.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryAction}
              disabled={lifecyclePending}
              onClick={() => recover.mutate({ deckId: deck.id })}
            >
              Recover
            </button>
            <button
              type="button"
              className={secondaryAction}
              disabled={lifecyclePending}
              onClick={() => destroy.mutate({ deckId: deck.id })}
            >
              Delete permanently
            </button>
          </div>
        </div>
      )}

      <DeckNotes
        notes={deck.description}
        editable={editable}
        onSave={(description) => setDescription.mutateAsync({ id: deck.id, description })}
      />

      {importing && editable && (
        <DeckImportPanel
          deckId={deck.id}
          onClose={() => setImporting(false)}
          onImported={({ cards }) => {
            setImporting(false);
            toast.success(`Imported ${cards} ${cards === 1 ? "card" : "cards"}.`);
          }}
        />
      )}

      {sharing && canShare && (
        <DeckSharePanel
          deckId={deck.id}
          deckName={deck.name}
          shared={deck.shareEnabled}
          pending={setShared.isLoading}
          onChange={(shared) => {
            setShared.mutate(
              { deckId: deck.id, shared },
              {
                onSuccess: () =>
                  toast.success(shared ? "Sharing's on. Send the link to your friends." : "Back to just you."),
              },
            );
          }}
          onClose={() => setSharing(false)}
        />
      )}

      {toCollection && canAddToCollection && !empty && (
        <DeckToCollectionPanel
          deckName={deck.name}
          cards={deck.cards}
          ownership={ownershipQuery.data ? ownershipByCardId : undefined}
          collection={collectionTarget}
          onClose={() => setToCollection(false)}
          onAdded={({ cards, collectionName }) => {
            setToCollection(false);
            toast.success(`Added ${cards} ${cards === 1 ? "card" : "cards"} to ${collectionName}.`);
          }}
        />
      )}

      {actionError && (
        <p role="alert" className="text-red-600 dark:text-red-500">
          Something went wrong: {actionError.message}
        </p>
      )}

      <div className={adding && editable ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start" : ""}>
        <div className="flex min-w-0 flex-col gap-8">
          {empty ? (
            editable ? (
              <section
                aria-label="Fill this deck"
                className={`${panel} flex flex-col items-center gap-5 py-10 text-center`}
              >
                <div className="flex flex-col gap-2">
                  <h2 className="text-2xl font-bold">No cards yet</h2>
                  <p className={`max-w-md ${mutedText}`}>
                    Paste a list from Moxfield, Archidekt or wherever you brew, or look cards up one at a time.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <button type="button" className={primaryAction} onClick={openImport}>
                    Import a deck list
                  </button>
                  <button type="button" className={secondaryAction} onClick={openAdd}>
                    Add cards
                  </button>
                </div>
              </section>
            ) : (
              <p className={mutedText}>No cards in this deck.</p>
            )
          ) : (
            <>
              <div id={PROBLEMS_ID} className="scroll-mt-40">
                <DeckStats
                  cards={deck.cards}
                  format={deck.format}
                  problems={problems}
                  ownership={ownershipQuery.data}
                  ownershipError={ownershipQuery.isError}
                  onRetryOwnership={() => void ownershipQuery.refetch()}
                />
              </div>

              <section ref={setCardsSection} aria-label="Cards" className="flex flex-col gap-4">
                <h2 className="sr-only">Cards</h2>
                {canAddToCollection && owned && (owned.missing > 0 || deckAddCopies || (deckCopies && missingBarShown)) && (
                  <MissingCardsBar missing={owned.missing} collection={collectionTarget} addCopies={deckAddCopies} />
                )}
                <DeckCardList
                  cards={deck.cards}
                  format={deck.format}
                  ownership={ownershipByCardId}
                  slotsFor={copyTracking && isOwner ? slotsFor : undefined}
                  editable={editable}
                  disabled={moveCard.isLoading || switchPrinting.isLoading}
                  onIncrement={(cardId, board) => addCard.mutate({ deckId: deck.id, cardId, board })}
                  onDecrement={(cardId, board) => removeCard.mutate({ deckId: deck.id, cardId, board })}
                  onMove={(cardId, from, to) => moveCard.mutate({ deckId: deck.id, cardId, from, to })}
                  onSetProxies={
                    deckCopies
                      ? (cardId, board, proxies) => setProxies.mutate({ deckId: deck.id, cardId, board, proxies })
                      : undefined
                  }
                  onSetFinish={
                    deckFoil && editable
                      ? (cardId, board, finish) => setFinish.mutate({ deckId: deck.id, cardId, board, finish })
                      : undefined
                  }
                  onSwitchPrinting={
                    deckCopies && editable
                      ? (fromCardId, board, toCardId) =>
                          switchPrinting.mutate({ deckId: deck.id, board, fromCardId, toCardId })
                      : undefined
                  }
                  onAddMissing={canAddToCollection && collectionTarget.target ? (card) => void addMissing(card) : undefined}
                  onAddCopy={
                    canAddToCollection && deckAddCopies && collectionTarget.target
                      ? (card) => void addMissing(card)
                      : undefined
                  }
                  addMissingTo={collectionTarget.targetName}
                  addingMissing={addingMissing}
                  onManage={copyTracking && isOwner ? setManaging : undefined}
                />
                {managing && managingEntry && (
                  <CardDrawer
                    deckId={deck.id}
                    card={managing}
                    onClose={() => setManaging(null)}
                    deckCount={{ count: managingEntry.count, proxies: managingEntry.proxies, settled: !deckSaving }}
                    addMissing={
                      canAddToCollection && collectionTarget.target && managing.missing
                        ? {
                            to: collectionTarget.targetName,
                            adding: addingMissing.has(managing.cardId),
                            // The drawer stays open and shows the new copies at once.
                            onAdd: async () => {
                              const { missing } = managing;
                              if (!missing) return false;
                              return addMissing({ cardId: managing.cardId, name: managing.name, ...missing });
                            },
                          }
                        : undefined
                    }
                  />
                )}
              </section>

              {deckCombos && (
                <DeckCombos
                  deckId={deck.id}
                  listKey={listKey}
                  adding={addCard.isLoading}
                  onAdd={
                    editable
                      ? (cardId, name) =>
                          addCard.mutate(
                            { deckId: deck.id, cardId, board: "main" },
                            { onSuccess: () => toast.success(`Added ${name} to the main deck.`) },
                          )
                      : undefined
                  }
                />
              )}
            </>
          )}
        </div>
        {adding && editable && (
          <DeckAddPanel
            format={deck.format}
            boards={addTargetsFor(boards, deck.format)}
            inDeck={inDeck}
            deckId={deck.id}
            onAdd={(cardId, board) => addCard.mutateAsync({ deckId: deck.id, cardId, board })}
            onUndo={(cardId, board) => removeCard.mutate({ deckId: deck.id, cardId, board })}
            onClose={() => setAdding(false)}
          />
        )}
      </div>
    </div>
  );
}
