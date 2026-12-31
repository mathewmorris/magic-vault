"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { chip, iconButton, selectInput, textInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import ManaSymbols from "~/components/ManaSymbols";
import { CardImage } from "~/components/deck/CardBack";
import { type RouterOutputs } from "~/utils/api";
import { CARD_TYPE_GROUP_LABELS } from "~/utils/deck/cardType";
import { sideboardRefusal, type DeckBoard } from "~/utils/deck/checkDeck";
import {
  boardLabel,
  boardsFor,
  moveTargetsFor,
  DECK_SORT_LABELS,
  DECK_SORTS,
  deckCardView,
  finishChoices,
  groupByType,
  isDeckSort,
  matchesQuery,
  sortDeckEntries,
  type DeckCardView,
  type DeckSort,
} from "~/utils/deck/deckCardView";
import { copiesInOtherDecks, ownedOtherPrinting, printingLabel, type OwnershipEntry } from "~/utils/deck/ownership";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { cardFinishes, defaultFinish, formatUsd, isFinish, type Finish } from "~/utils/price";
import { useNeverShorter } from "~/utils/useNeverShorter";
import { useStoredState } from "~/utils/useStoredState";
import CardPeek, { Faces, type PeekedCard } from "./CardPeek";
import { searchInputProps } from "~/components/searchInputProps";

export type DeckCardEntry = RouterOutputs["deck"]["getById"]["cards"][number];

export type DeckView = "cards" | "stacked" | "art" | "list";
const DECK_VIEW_LABELS: Record<DeckView, string> = { cards: "Cards", stacked: "Stacked", art: "Art", list: "List" };
const isDeckView = (value: unknown): value is DeckView =>
  value === "cards" || value === "stacked" || value === "art" || value === "list";
/** The views drawn as rows or tiles; Stacked draws its own stacks. */
type RowView = Exclude<DeckView, "stacked">;

export type CardSize = "small" | "medium" | "large";
const CARD_SIZES: CardSize[] = ["small", "medium", "large"];
const CARD_SIZE_LABELS: Record<CardSize, string> = { small: "S", medium: "M", large: "L" };
const CARD_SIZE_NAMES: Record<CardSize, string> = { small: "Small cards", medium: "Medium cards", large: "Large cards" };
const isCardSize = (value: unknown): value is CardSize => value === "small" || value === "medium" || value === "large";
/** The Cards view's grid at each card size. Medium is the size it always had. */
const CARD_GRID: Record<CardSize, string> = {
  small: "grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8",
  medium: "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6",
  large: "grid grid-cols-1 gap-x-4 gap-y-6 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4",
};
/** The Stacked view's columns of stacks at each card size. */
const STACK_GRID: Record<CardSize, string> = {
  small: "grid-cols-3 min-[480px]:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8",
  medium: "grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
  large: "grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4",
};

export type OwnFilter = "all" | "need" | "have";
const OWN_FILTERS: OwnFilter[] = ["all", "need", "have"];
const OWN_FILTER_LABELS: Record<OwnFilter, string> = { all: "All cards", need: "Cards I need", have: "Cards I have" };
const isOwnFilter = (value: unknown): value is OwnFilter => value === "all" || value === "need" || value === "have";

/** Does a card pass the ownership filter? Cards with no ownership info only show under "All cards". */
export function passesOwnFilter(entry: OwnershipEntry | undefined, filter: OwnFilter, rowMissing?: number): boolean {
  if (filter === "all") return true;
  if (!entry) return false;
  // The drawer's count for this row, when there is one (see rowCovered).
  const missing = rowMissing ?? entry.missing;
  return filter === "need" ? missing > 0 : missing === 0;
}

/**
 * How many of a row's copies are covered: its proxies plus the copies you
 * own, or the drawer's count when there is one, so a copy used by another
 * board of the deck isn't counted twice.
 */
export function rowCovered(
  row: { view: { id: string }; board: DeckBoard; proxies: number },
  owned: number,
  count: number,
  slotsFor?: Handlers["slotsFor"],
): number {
  const slots = slotsFor?.(row.view.id, row.board);
  if (slots) return Math.max(0, Math.min(count, slots.covered));
  const proxies = Math.min(row.proxies, count);
  return proxies + Math.min(owned, count - proxies);
}

/** Where a type's section starts, for the type list to jump to. */
const typeAnchor = (board: DeckBoard, group: string) => `deck-${board}-${group}`;
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const BOARD_ORDER: DeckBoard[] = ["commander", "main", "side"];

type Handlers = {
  disabled?: boolean;
  /** Left out for a row that can't grow, like leftovers on a sideboard the format doesn't have. */
  onIncrement?: (cardId: string, board: DeckBoard) => void;
  onDecrement: (cardId: string, board: DeckBoard) => void;
  /** Moves every copy of the card from one board to another. */
  onMove: (cardId: string, from: DeckBoard, to: DeckBoard) => void;
  /** Marks the entry foil, etched or not. Left out, the row menu has no finish buttons. */
  onSetFinish?: (cardId: string, board: DeckBoard, finish: Finish) => void;
  /** Sets how many of the entry's copies are proxies. Left out, there's no proxy control. */
  onSetProxies?: (cardId: string, board: DeckBoard, proxies: number) => void;
  /**
   * Adds the copies you're short of to a collection in one tap (issue 157).
   * Left out, the need counts are plain text.
   */
  onAddMissing?: (card: { cardId: string; name: string; finish: Finish; quantity: number }) => void;
  /** The collection those copies go to, for the buttons' labels. */
  addMissingTo?: string;
  /**
   * Adds one more copy of a card you already own enough of (issue 198, Reid),
   * to the same collection as the need counts. Left out, there's no "+1".
   */
  onAddCopy?: (card: { cardId: string; name: string; finish: Finish; quantity: number }) => void;
  /** Card ids being added right now. */
  addingMissing?: ReadonlySet<string>;
  /**
   * Swaps the entry to another printing you own (Mat, PR 172). Left out, the
   * other-printing note has no switch button.
   */
  onSwitchPrinting?: (fromCardId: string, board: DeckBoard, toCardId: string) => void;
  /**
   * Opens the "Manage this card" drawer (issue 206, step 2). Given, the owned
   * pill opens the drawer instead of adding the missing copies.
   */
  /**
   * The drawer's count for a row (issue 206, Mat Dec 31): how many of its
   * copies are covered, with a copy already used by another board of this
   * deck left out. Given, the pill, its Add amount and "Cards I need" use it
   * instead of everything you own.
   */
  slotsFor?: (cardId: string, board: DeckBoard) => { covered: number } | undefined;
  onManage?: (card: {
    cardId: string;
    name: string;
    board: DeckBoard;
    /** What today's one-tap add would add, so the drawer can offer it. */
    missing?: { finish: Finish; quantity: number };
  }) => void;
};

type DeckCardListProps = Handlers & {
  cards: DeckCardEntry[];
  /** The deck's format, which decides the board names and whether there's a commander board. */
  format: string;
  /** Ownership by card id; a card missing here just shows no ownership yet. */
  ownership: Map<string, OwnershipEntry>;
  editable?: boolean;
};

type Row = {
  view: DeckCardView;
  count: number;
  board: DeckBoard;
  finish: Finish;
  /** Finishes the card is printed in; empty when the card has no list stored. */
  printed: Finish[];
  /** How many of count are proxies (at most count). */
  proxies: number;
};

type RowProps = {
  row: Row;
  /** Card name plus board, so the same card on two boards gets its own controls. */
  label: string;
  owned: OwnershipEntry | undefined;
  editable: boolean;
  moveTargets: DeckBoard[];
  format: string;
  handlers: Handlers;
  /** Whole card images: the Cards view and the List view's pop-out. */
  cardImages: boolean;
  /** Wide-screen List view: show the hovered card in the page's preview spot. */
  onPeek?: (card: PeekedCard | null) => void;
  /** Show the type line under the name (when the list isn't grouped by type). */
  showType?: boolean;
};

function total(rows: Row[]) {
  return rows.reduce((sum, row) => sum + row.count, 0);
}

/** Owned copies against this row's count, so sideboard rows read the same way. */
function OwnedBadge({
  row,
  entry,
  count,
  handlers,
}: {
  row: Row;
  entry: OwnershipEntry | undefined;
  count: number;
  handlers: Handlers;
}) {
  if (!entry) return null;
  const proxies = Math.min(row.proxies, count);
  const covered = rowCovered(row, entry.owned, count, handlers.slotsFor);
  const className = `shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
    covered === count
      ? "bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400"
      : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
  }`;
  const title = `You own ${entry.owned} in your collections, in any printing`;
  const text = `own ${covered} of ${count}`;
  const badge = handlers.onManage ? (
    <ManageButton row={row} need={count - covered} handlers={handlers} className={`${className} ${addable}`}>
      {text}
    </ManageButton>
  ) : covered < count && handlers.onAddMissing ? (
      <AddMissingButton row={row} need={count - covered} handlers={handlers} className={`${className} ${addable}`}>
        {text}
      </AddMissingButton>
    ) : (
      <span className={className} title={title}>
        {text}
      </span>
    );
  // "+1" when you own enough already (issue 198).
  const more =
    covered >= count && handlers.onAddCopy ? (
      <AddCopyButton row={row} handlers={handlers} className={addCopyPill} />
    ) : null;
  const copies = isFeatureEnabled("deckCopies");
  // With "+1" or the copies marks in the row it wraps instead of pushing a phone's
  // grid sideways ("own 1 of 4 · add" and "other printing" ran into the next card).
  const wrapper =
    more !== null || copies
      ? "inline-flex min-w-0 max-w-full flex-wrap items-center gap-1"
      : "inline-flex shrink-0 items-center gap-1";
  if (!copies) {
    if (!more) return badge;
    return (
      <span className={wrapper}>
        {badge}
        {more}
      </span>
    );
  }
  return (
    <span className={wrapper}>
      {badge}
      {more}
      <PrintingMark row={row} entry={entry} count={count} handlers={handlers} />
      <ElsewhereMark row={row} entry={entry} count={count} />
      <ProxyMark proxies={proxies} />
    </span>
  );
}

/** The other decks a card's copies are in, for the mark and its list. */
function elsewhereFor(row: Row, entry: OwnershipEntry, count: number) {
  // Older cached data has no list.
  const decks = entry.otherDecks ?? [];
  return {
    decks,
    built: decks.filter((deck) => deck.built),
    taken: copiesInOtherDecks(
      { needed: count, proxies: row.proxies, owned: entry.owned, inBuiltDecks: entry.inBuiltDecks ?? 0 },
      count,
      Math.min(row.proxies, count),
    ),
  };
}

/**
 * A "*" after the owned count when a copy you own is sitting in another built
 * deck (Reid's ask). Tap it for the decks, each a link, so you know where to
 * pull it from. Unbuilt decks that list the card show in the list too.
 */
function ElsewhereMark({
  row,
  entry,
  count,
  onCard = false,
}: {
  row: Row;
  entry: OwnershipEntry;
  count: number;
  /** On a card picture (Stacked view): a filled pill that stands out on the art. */
  onCard?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const { decks, built, taken } = elsewhereFor(row, entry, count);
  if (built.length === 0) return null;
  const name = row.view.name;
  const where = built.map((deck) => deck.name).join(", ");
  return (
    // On a card the list hangs from the card-wide strip of marks, so it stays
    // on screen on a phone; elsewhere it hangs from the mark.
    <span ref={ref} className={onCard ? "inline-flex" : "relative inline-flex"}>
      <button
        type="button"
        className={
          onCard
            ? "min-w-[1.75rem] rounded-full bg-amber-500 px-2 text-sm font-bold leading-5 text-white shadow"
            : "min-w-[1.5rem] rounded-full bg-amber-500 px-1.5 text-sm font-bold leading-4 text-white"
        }
        aria-label={`${name} is in ${where}`}
        aria-expanded={open}
        title={taken > 0 ? `${taken} of your copies ${taken === 1 ? "is" : "are"} in another deck` : `Also in ${where}`}
        onClick={() => setOpen(!open)}
      >
        {/* A heavy star: the font's own "*" sits high and tiny. */}
        ✱
      </button>
      {open && (
        <span
          role="dialog"
          aria-label={`Where your ${name} copies are`}
          className={`absolute ${onCard ? "inset-x-0 top-full mt-1" : "left-0 top-full mt-1 w-56"} z-30 flex flex-col gap-1 rounded-xl border border-gray-200 bg-white p-2 text-left text-xs shadow-lg dark:border-gray-800 dark:bg-gray-950`}
        >
          <span className={mutedText}>
            You own {entry.owned}.{" "}
            {taken > 0
              ? `${taken} ${taken === 1 ? "is" : "are"} in another deck.`
              : "Enough are free for this deck."}
          </span>
          {decks.map((deck) => (
            <Link
              key={deck.deckId}
              href={`/deck/${deck.deckId}`}
              className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 font-semibold hover:bg-gray-100 hover:text-pink-600 dark:hover:bg-gray-900 dark:hover:text-pink-300"
            >
              <span className="min-w-0 truncate">{deck.name}</span>
              <span className={`shrink-0 font-normal ${mutedText}`}>
                {deck.count} {deck.built ? "· built" : "· listed"}
              </span>
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}

/** Closes a little popover on a tap outside it or Escape. */
function useDismiss(open: boolean, setOpen: (open: boolean) => void, ref: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen, ref]);
}

/**
 * When the copies you own are another printing than the one in the deck,
 * they still count (Mat's pick, PR 172), and this says so. Tap it for which
 * printing you own and a switch to it.
 */
function PrintingMark({
  row,
  entry,
  count,
  handlers,
  onCard = false,
}: {
  row: Row;
  entry: OwnershipEntry;
  count: number;
  handlers?: Handlers;
  onCard?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useDismiss(open, setOpen, ref);
  const real = count - Math.min(row.proxies, count);
  const other = ownedOtherPrinting(entry, row.view.id, real);
  if (!other) return null;
  const name = row.view.name;
  const where = printingLabel(other);
  const switchTo = handlers?.onSwitchPrinting;
  return (
    <span ref={ref} className={onCard ? "inline-flex" : "relative inline-flex"}>
      <button
        type="button"
        className={
          onCard
            ? "rounded-full bg-sky-600 px-1.5 text-xs font-semibold leading-5 text-white shadow"
            : "shrink-0 rounded-full border border-sky-500 px-1.5 text-[0.65rem] font-semibold uppercase leading-4 tracking-wide text-sky-700 dark:border-sky-400 dark:text-sky-300"
        }
        aria-label={`${name}: yours is another printing`}
        aria-expanded={open}
        title={`Yours is ${where}`}
        onClick={() => setOpen(!open)}
      >
        {onCard ? "⇄" : "other printing"}
      </button>
      {open && (
        <span
          role="dialog"
          aria-label={`Your printing of ${name}`}
          className={`absolute ${onCard ? "inset-x-0 top-full mt-1" : "left-0 top-full mt-1 w-56"} z-30 flex flex-col gap-1.5 rounded-xl border border-gray-200 bg-white p-2 text-left text-xs shadow-lg dark:border-gray-800 dark:bg-gray-950`}
        >
          <span className={mutedText}>
            You own {other.count} from {where}, not this printing. {other.count === 1 ? "It counts" : "They count"} here.
          </span>
          {switchTo && (
            <button
              type="button"
              className="self-start rounded-full bg-pink-600 px-2.5 py-1 font-semibold text-white hover:bg-pink-700 disabled:opacity-60"
              disabled={handlers?.disabled}
              onClick={() => {
                setOpen(false);
                switchTo(row.view.id, row.board, other.cardId);
              }}
            >
              Switch to yours
            </button>
          )}
        </span>
      )}
    </span>
  );
}

/**
 * "1 proxy" or "2 proxies" for stand-ins in this entry; nothing when there are
 * none. Always with the number, so one proxy doesn't read as all of them.
 */
function ProxyMark({ proxies, onCard = false }: { proxies: number; onCard?: boolean }) {
  if (proxies <= 0) return null;
  return (
    <span
      className={
        onCard
          ? "shrink-0 rounded-full border border-dashed border-gray-500 bg-white/90 px-1.5 text-xs font-semibold leading-5 text-gray-800 shadow dark:bg-gray-950/90 dark:text-gray-100"
          : "shrink-0 rounded-full border border-dashed border-gray-400 px-1.5 text-[0.65rem] font-semibold uppercase leading-4 tracking-wide text-gray-600 dark:border-gray-600 dark:text-gray-300"
      }
      title="Proxies stand in for a card and don't use one you own"
    >
      {proxies} {proxies === 1 ? "proxy" : "proxies"}
    </span>
  );
}

/** How many of the entry's copies are proxies, 0 up to the count. */
function ProxyPicker({ row, label, handlers }: Pick<RowProps, "row" | "label" | "handlers">) {
  const { view, board, count, proxies } = row;
  const set = handlers.onSetProxies;
  if (!set) return null;
  return (
    <div role="group" aria-label={`${label} proxies`} className="flex items-center gap-1.5 text-xs">
      <span className={mutedText}>Proxies</span>
      <button
        type="button"
        className={`${iconButton} h-6 w-6 text-xs`}
        aria-label={`One fewer proxy ${label}`}
        disabled={handlers.disabled === true || proxies <= 0}
        onClick={() => set(view.id, board, proxies - 1)}
      >
        -
      </button>
      <span className="min-w-[2ch] text-center font-semibold tabular-nums" aria-label={`${label} proxy count`}>
        {proxies}
      </span>
      <button
        type="button"
        className={`${iconButton} h-6 w-6 text-xs`}
        aria-label={`One more proxy ${label}`}
        disabled={handlers.disabled === true || proxies >= count}
        onClick={() => set(view.id, board, proxies + 1)}
      >
        +
      </button>
    </div>
  );
}

/** Hover and focus look for a count you can tap to add the missing copies. */
const addable =
  "inline-flex items-center gap-1 transition hover:ring-2 hover:ring-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:cursor-wait disabled:opacity-60";

/**
 * A shortfall count you can tap: adds the copies you're missing of this
 * printing to the page's collection. Keeps the deck's foil mark when the
 * card comes that way.
 */
/** The pill as a button that opens the "Manage this card" drawer (issue 206, step 2). */
function ManageButton({
  row,
  need,
  handlers,
  className,
  children,
}: {
  row: Row;
  /** Copies you're short of; the drawer offers to add them. */
  need: number;
  handlers: Handlers;
  className: string;
  children: ReactNode;
}) {
  const { view } = row;
  return (
    <button
      type="button"
      className={className}
      aria-label={`Manage ${view.name}`}
      aria-haspopup="dialog"
      title="Manage this card"
      onClick={() =>
        handlers.onManage?.({
          cardId: view.id,
          name: view.name,
          board: row.board,
          ...(need > 0 ? { missing: { finish: finishToAdd(row), quantity: need } } : {}),
        })
      }
    >
      {children}
    </button>
  );
}

function AddMissingButton({
  row,
  need,
  handlers,
  className,
  children,
  compact = false,
}: {
  row: Row;
  need: number;
  handlers: Handlers;
  className: string;
  children: ReactNode;
  /** Just the children, no "· add": for the Stacked view, where the pill sits on the card's name. */
  compact?: boolean;
}) {
  const { view } = row;
  if (handlers.onManage) {
    return (
      <ManageButton row={row} need={need} handlers={handlers} className={className}>
        {children}
      </ManageButton>
    );
  }
  const finish = finishToAdd(row);
  const adding = handlers.addingMissing?.has(view.id) ?? false;
  const where = handlers.addMissingTo ?? "your collection";
  return (
    <button
      type="button"
      className={className}
      disabled={adding}
      aria-label={`Add ${need} ${view.name} to ${where}`}
      title={`Add ${need} to ${where}`}
      onClick={() => handlers.onAddMissing?.({ cardId: view.id, name: view.name, finish, quantity: need })}
    >
      {adding ? (
        compact ? "..." : "adding..."
      ) : compact ? (
        children
      ) : (
        <>
          {children}
          <span aria-hidden="true" className="opacity-60">
            ·
          </span>
          <span aria-hidden="true" className="underline decoration-dotted underline-offset-2">
            add
          </span>
        </>
      )}
    </button>
  );
}

/** The deck entry's finish when the card comes that way, otherwise the card's usual one. */
function finishToAdd(row: Row): Finish {
  return row.printed.length === 0 || row.printed.includes(row.finish) ? row.finish : defaultFinish(row.printed);
}

/** The "+1" pill next to an owned count, in the Cards, Art and List views. */
const addCopyPill =
  "shrink-0 rounded-full border border-current px-1.5 py-0.5 text-xs font-semibold tabular-nums text-gray-600 hover:text-pink-600 dark:text-gray-300 dark:hover:text-pink-300";

/**
 * "+1": one more copy of a card you already own enough of goes to the page's
 * collection (issue 198, Reid). It's possible to own more copies than a deck
 * plays, so this works even when nothing is missing.
 */
function AddCopyButton({ row, handlers, className }: { row: Row; handlers: Handlers; className: string }) {
  const { view } = row;
  const adding = handlers.addingMissing?.has(view.id) ?? false;
  const where = handlers.addMissingTo ?? "your collection";
  return (
    <button
      type="button"
      className={`${className} ${addable}`}
      disabled={adding}
      aria-label={`Add another ${view.name} to ${where}`}
      title={`Add another copy to ${where}`}
      onClick={() =>
        handlers.onAddCopy?.({ cardId: view.id, name: view.name, finish: finishToAdd(row), quantity: 1 })
      }
    >
      {adding ? "..." : "+1"}
    </button>
  );
}

/**
 * The price of one copy. `steady` keeps it the same width at any count, for
 * tiles where it shares a line with the owned pill: "each" turning up with the
 * second copy didn't fit on a phone, and the new line pushed the cards below
 * down as you tapped +. Screen readers still hear it.
 */
function Price({ row, label, steady = false }: { row: Row; label: string; steady?: boolean }) {
  const { priceCents } = row.view;
  return (
    <span
      className="relative shrink-0 text-sm font-semibold tabular-nums"
      aria-label={`${label} price`}
      title={priceCents !== null && row.count > 1 ? "Price for one copy" : undefined}
    >
      {priceCents === null ? (
        <span className={`font-normal ${mutedText}`}>no price</span>
      ) : row.count > 1 ? (
        <>
          {formatUsd(priceCents)}
          <span className={steady ? "sr-only" : `font-normal ${mutedText}`}> each</span>
        </>
      ) : (
        formatUsd(priceCents)
      )}
    </span>
  );
}

function Controls({ row, label, moveTargets, format, handlers }: Omit<RowProps, "owned" | "editable" | "cardImages">) {
  const { view, count, board } = row;
  const { disabled, onDecrement, onIncrement, onMove } = handlers;
  return (
    // A tap here keeps this row under your thumb while the lines above it change (useKeepTappedInPlace).
    <div data-keep-in-place className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={iconButton}
          aria-label={`Remove one ${label}`}
          disabled={disabled}
          onClick={() => onDecrement(view.id, board)}
        >
          -
        </button>
        <span className="min-w-[2ch] text-center font-semibold tabular-nums" aria-label={`${label} count`}>
          {count}
        </span>
        {onIncrement && (
          <button
            type="button"
            className={iconButton}
            aria-label={`Add one ${label}`}
            disabled={disabled}
            onClick={() => onIncrement(view.id, board)}
          >
            +
          </button>
        )}
      </div>
      {moveTargets.length > 0 && (
        <select
          aria-label={`Move ${label}`}
          className={`${selectInput} min-w-0 max-w-full py-1 text-xs`}
          value=""
          disabled={disabled}
          onChange={(e) => {
            const to = moveTargets.find((target) => target === e.target.value);
            if (to) onMove(view.id, board, to);
          }}
        >
          <option value="" disabled>
            Move to
          </option>
          {moveTargets.map((target) => (
            <option key={target} value={target}>
              {boardLabel(target, format)}
            </option>
          ))}
        </select>
      )}
      <ProxyPicker row={row} label={label} handlers={handlers} />
    </div>
  );
}

/**
 * The whole card, so you can read it without opening it, with the count,
 * price and controls in a band under it. Double-faced cards flip.
 */
function CardImageTile({ row, label, owned, editable, moveTargets, format, handlers }: RowProps) {
  const { view, count } = row;
  const [face, setFace] = useState(0);
  const images = view.cardImages;
  const twoFaced = images.length > 1;
  const src = images[face] ?? images[0] ?? null;
  const side = face === 0 ? "front" : "back";
  // "own 1 of 1 +1" turning into "own 1 of 2 · add" can drop a line, which slid
  // the + up and the next row's card under your thumb on a phone (issue 171).
  const badges = useNeverShorter<HTMLDivElement>();
  return (
    // min-w-0 so a long "Move to" pick can't widen the grid column past a phone screen.
    <li className="flex min-w-0 flex-col gap-2">
      <Link
        href={`/card/${view.id}`}
        className="group relative block aspect-[488/680] overflow-hidden rounded-[4.75%/3.5%] bg-gradient-to-br from-purple-100 to-pink-100 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg dark:from-purple-950 dark:to-gray-900"
      >
        {src ? (
          // A card back holds the spot until the image loads; the browser lazy loads off-screen cards.
          <CardImage
            key={src}
            src={src}
            alt={twoFaced ? `${view.name} (${side})` : view.name}
            fill
            sizes="(min-width: 1536px) 16vw, (min-width: 1024px) 22vw, (min-width: 640px) 30vw, 48vw"
            className="object-cover"
            // Straight from Scryfall's CDN, like the art tiles.
            unoptimized
          />
        ) : (
          <span className="flex h-full items-center justify-center p-3 text-center font-semibold">{view.name}</span>
        )}
      </Link>
      <div className="flex flex-col gap-1.5 px-0.5">
        <div ref={badges.ref} style={badges.style} className="flex flex-wrap items-center gap-2">
          {!editable && (
            <span className="text-sm font-semibold tabular-nums" aria-label={`${label} count`}>
              x{count}
            </span>
          )}
          <OwnedBadge row={row} entry={owned} count={count} handlers={handlers} />
          <span className="ml-auto flex items-center gap-2">
            {twoFaced && (
              <button
                type="button"
                className="rounded-full border border-gray-300 px-2 py-0.5 text-xs font-semibold hover:text-pink-600 dark:border-gray-700 dark:hover:text-pink-300"
                aria-label={`Show the ${face === 0 ? "back" : "front"} of ${label}`}
                aria-pressed={face === 1}
                onClick={() => setFace(face === 0 ? 1 : 0)}
              >
                Flip
              </button>
            )}
            <Price row={row} label={label} steady />
          </span>
        </div>
        {editable && <Controls row={row} label={label} moveTargets={moveTargets} format={format} handlers={handlers} />}
      </div>
    </li>
  );
}

/** Art on top, a solid band with everything else under it. Never text over the art. */
function ArtTile({ row, label, owned, editable, moveTargets, format, handlers }: RowProps) {
  const { view, count } = row;
  // Same as the Cards view: the badge line never gets shorter under a tap.
  const badges = useNeverShorter<HTMLDivElement>();
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:shadow-md dark:border-gray-800 dark:bg-gray-950 dark:hover:border-purple-700">
      <Link
        href={`/card/${view.id}`}
        className="group relative block aspect-[4/3] overflow-hidden bg-gradient-to-br from-purple-100 to-pink-100 dark:from-purple-950 dark:to-gray-900"
        aria-label={view.name}
      >
        {view.art ? (
          <Image
            src={view.art}
            alt=""
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 768px) 30vw, 50vw"
            className="object-cover transition duration-300 group-hover:scale-105"
            // Straight from Scryfall's CDN, like the collection tiles.
            unoptimized
          />
        ) : view.image ? (
          <Image src={view.image} alt="" fill sizes="20vw" className="object-contain p-2" unoptimized />
        ) : (
          <span className="flex h-full items-center justify-center p-3 text-center font-semibold">{view.name}</span>
        )}
        <span className="absolute right-2 top-2 rounded-full bg-gray-950/80 px-2 py-0.5 text-xs font-bold text-white">
          x{count}
        </span>
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={`/card/${view.id}`}
            className="min-w-0 font-semibold leading-tight hover:text-pink-600 dark:hover:text-pink-300"
          >
            {view.name}
          </Link>
          {view.manaCost && (
            <span className="shrink-0 text-sm">
              <ManaSymbols cost={view.manaCost} size="sm" />
            </span>
          )}
        </div>
        {view.typeLine && <p className={`truncate text-xs ${mutedText}`}>{view.typeLine}</p>}
        <div ref={badges.ref} style={badges.style} className="flex items-center justify-between gap-2">
          <OwnedBadge row={row} entry={owned} count={row.count} handlers={handlers} />
          <span className="ml-auto">
            <Price row={row} label={label} steady />
          </span>
        </div>
        {view.art && (
          <p className="text-[10px] leading-tight text-gray-500">
            {view.artist ? `Art: ${view.artist}, ` : ""}© Wizards of the Coast
          </p>
        )}
        {editable && (
          <div className="mt-auto pt-1">
            <Controls row={row} label={label} moveTargets={moveTargets} format={format} handlers={handlers} />
          </div>
        )}
      </div>
    </li>
  );
}

/** One dense line per card: count, name, cost, type, price, owned. */
function ListRow({ row, label, owned, editable, moveTargets, format, handlers, cardImages }: RowProps) {
  const { view, count } = row;
  return (
    <li className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!editable && (
          <span className="w-8 shrink-0 text-right font-semibold tabular-nums" aria-label={`${label} count`}>
            {count}
          </span>
        )}
        <CardPeek
          href={`/card/${view.id}`}
          name={view.name}
          images={cardImages ? view.cardImages : []}
          className="min-w-0 truncate font-semibold hover:text-pink-600 dark:hover:text-pink-300"
        >
          {view.name}
        </CardPeek>
        {view.manaCost && (
          <span className="shrink-0 text-sm">
            <ManaSymbols cost={view.manaCost} size="sm" />
          </span>
        )}
        {view.typeLine && (
          <span className={`hidden min-w-0 truncate text-xs md:inline ${mutedText}`}>{view.typeLine}</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <Price row={row} label={label} />
          <OwnedBadge row={row} entry={owned} count={row.count} handlers={handlers} />
        </span>
      </div>
      {editable && (
        <Controls row={row} label={label} moveTargets={moveTargets} format={format} handlers={handlers} />
      )}
    </li>
  );
}

function Stepper({ row, label, handlers }: Pick<RowProps, "row" | "label" | "handlers">) {
  const { view, count, board } = row;
  const { disabled, onDecrement, onIncrement } = handlers;
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        className={iconButton}
        aria-label={`Remove one ${label}`}
        disabled={disabled}
        onClick={() => onDecrement(view.id, board)}
      >
        -
      </button>
      <span className="min-w-[2ch] text-center font-semibold tabular-nums" aria-label={`${label} count`}>
        {count}
      </span>
      {onIncrement && (
        <button
          type="button"
          className={iconButton}
          aria-label={`Add one ${label}`}
          disabled={disabled}
          onClick={() => onIncrement(view.id, board)}
        >
          +
        </button>
      )}
    </div>
  );
}

/** Only the shortfall: nothing when you own enough, a small red "need N" when you don't. Tap it to add them. */
function NeedBadge({
  row,
  entry,
  count,
  handlers,
}: {
  row: Row;
  entry: OwnershipEntry | undefined;
  count: number;
  handlers: Handlers;
}) {
  if (!entry) return null;
  const proxies = Math.min(row.proxies, count);
  const need = count - rowCovered(row, entry.owned, count, handlers.slotsFor);
  const copies = isFeatureEnabled("deckCopies");
  if (need <= 0) {
    // Hidden until the row is hovered on a screen with a mouse, so a long list stays calm.
    const more = handlers.onAddCopy ? (
      <AddCopyButton
        row={row}
        handlers={handlers}
        className={`${addCopyPill} py-0 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100`}
      />
    ) : null;
    if (!copies) return more;
    return (
      <>
        {more}
        <PrintingMark row={row} entry={entry} count={count} handlers={handlers} />
        <ElsewhereMark row={row} entry={entry} count={count} />
        <ProxyMark proxies={proxies} />
      </>
    );
  }
  const className = "shrink-0 text-xs font-semibold text-red-600 dark:text-red-400";
  const badge = (handlers.onAddMissing ?? handlers.onManage) ? (
      <AddMissingButton
        row={row}
        need={need}
        handlers={handlers}
        className={`${className} ${addable} rounded-full px-1.5 py-0.5 hover:bg-red-50 dark:hover:bg-red-950/40`}
      >
        need {need}
      </AddMissingButton>
    ) : (
      <span className={className} title={`You own ${entry.owned} in your collections, in any printing`}>
        need {need}
      </span>
    );
  if (!copies) return badge;
  return (
    <>
      {badge}
      <PrintingMark row={row} entry={entry} count={count} handlers={handlers} />
      <ElsewhereMark row={row} entry={entry} count={count} />
      <ProxyMark proxies={proxies} />
    </>
  );
}

const FINISH_PICK_LABELS: Record<Finish, string> = { nonfoil: "Not foil", foil: "Foil", etched: "Etched" };

/** Foil, etched or not, for the copy in this deck. Nothing to pick for a card only printed non-foil. */
function FinishPicker({
  row,
  label,
  onPick,
  disabled,
}: {
  row: Row;
  label: string;
  onPick: (finish: Finish) => void;
  disabled?: boolean;
}) {
  const choices = finishChoices(row.printed);
  if (choices.length === 0) return null;
  return (
    <div role="group" aria-label={`${label} finish`} className="flex flex-wrap gap-1">
      {choices.map((finish) => (
        <button
          key={finish}
          type="button"
          aria-pressed={row.finish === finish}
          disabled={disabled}
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            row.finish === finish
              ? "bg-pink-600 text-white"
              : "border border-gray-300 hover:text-pink-600 dark:border-gray-700 dark:hover:text-pink-300"
          }`}
          onClick={() => onPick(finish)}
        >
          {FINISH_PICK_LABELS[finish]}
        </button>
      ))}
    </div>
  );
}

/** A small shiny mark for a foil or etched copy; nothing for a plain one. */
function FoilMark({ finish, label }: { finish: Finish; label: string }) {
  if (finish === "nonfoil") return null;
  return (
    <span
      className="shrink-0 rounded-full border border-pink-300/70 px-1.5 text-[0.65rem] font-semibold uppercase leading-4 tracking-wide dark:border-pink-400/40"
      aria-label={`${label} is ${finish}`}
      title={finish === "foil" ? "Foil" : "Etched foil"}
    >
      <span className="bg-gradient-to-r from-pink-500 via-amber-400 to-sky-500 bg-clip-text text-transparent">
        {finish === "foil" ? "foil" : "etched"}
      </span>
    </span>
  );
}

/** The row's edit controls, tucked behind one small button so the list stays clean. */
function RowMenu({ row, label, moveTargets, format, handlers }: Omit<RowProps, "owned" | "editable" | "cardImages">) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const { view, board } = row;
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        className="rounded-full px-1.5 text-lg leading-none text-gray-500 hover:text-pink-600 dark:hover:text-pink-300"
        aria-label={`Edit ${label}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <div
          role="group"
          aria-label={`Edit ${label}`}
          className="absolute right-0 top-full z-20 mt-1 flex w-44 flex-col gap-2 rounded-xl border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-800 dark:bg-gray-950"
        >
          <Stepper row={row} label={label} handlers={handlers} />
          {handlers.onSetFinish && (
            <FinishPicker
              row={row}
              label={label}
              onPick={(finish) => {
                setOpen(false);
                handlers.onSetFinish?.(view.id, board, finish);
              }}
              disabled={handlers.disabled}
            />
          )}
          <ProxyPicker row={row} label={label} handlers={handlers} />
          {moveTargets.map((target) => (
            <button
              key={target}
              type="button"
              className="rounded-lg px-2 py-1 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-900"
              disabled={handlers.disabled}
              onClick={() => {
                setOpen(false);
                handlers.onMove(view.id, board, target);
              }}
            >
              Move to {boardLabel(target, format)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A tight row: "2x", the name and its cost on one line with the price, the
 * type under the name. Only a shortfall shows ("need 1"), and the edit
 * controls sit behind a small menu. Short enough for columns on a wide screen.
 */
function CompactListRow({
  row,
  label,
  owned,
  editable,
  moveTargets,
  format,
  handlers,
  cardImages,
  onPeek,
  showType = false,
}: RowProps) {
  const { view, count } = row;
  const showFoil = isFeatureEnabled("deckFoil");
  return (
    <li className="group flex break-inside-avoid items-center gap-2 rounded px-2 py-1 odd:bg-gray-100/80 hover:bg-pink-50 dark:odd:bg-white/[0.04] dark:hover:bg-pink-950/40">
      <span className="w-7 shrink-0 text-right text-sm tabular-nums">
        <span aria-label={`${label} count`}>{count}</span>
        <span aria-hidden="true">x</span>
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-2">
          <CardPeek
            href={`/card/${view.id}`}
            name={view.name}
            images={cardImages ? view.cardImages : []}
            onPeek={onPeek}
            className="min-w-[7rem] truncate text-sm font-medium hover:text-pink-600 dark:hover:text-pink-300"
          >
            {view.name}
          </CardPeek>
          {view.manaCost && (
            <span className="shrink-0 text-xs">
              <ManaSymbols cost={view.manaCost} size="sm" />
            </span>
          )}
          {showFoil && <FoilMark finish={row.finish} label={label} />}
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <NeedBadge row={row} entry={owned} count={count} handlers={handlers} />
            <Price row={row} label={label} />
          </span>
        </div>
        {showType && view.typeLine && <span className={`min-w-0 truncate text-xs ${mutedText}`}>{view.typeLine}</span>}
      </div>
      {editable && <RowMenu row={row} label={label} moveTargets={moveTargets} format={format} handlers={handlers} />}
    </li>
  );
}

/** One card in a stack: only its top strip, with the name and cost, shows until the last card. */
function StackedCard({
  row,
  label,
  owned,
  handlers,
}: {
  row: Row;
  label: string;
  owned?: OwnershipEntry;
  handlers?: Handlers;
}) {
  const { view, count } = row;
  const proxies = Math.min(row.proxies, count);
  const need = owned ? count - rowCovered(row, owned.owned, count, handlers?.slotsFor) : 0;
  // Where your copies are and how many are proxies (Reid's ask), on the card's strip too.
  const copies = isFeatureEnabled("deckCopies");
  const canAddMissing = need > 0 && Boolean(handlers?.onAddMissing ?? handlers?.onManage);
  const canAddCopy = Boolean(owned) && need <= 0 && Boolean(handlers?.onAddCopy);
  const src = view.cardImages[0] ?? null;
  return (
    // Each card after the first slides up over the one before, leaving that one's
    // name strip showing. A margin in % is a share of the stack's width, so the
    // strip stays the same share of the card at any size.
    <li className="group relative -mt-[118%] first:mt-0">
      <CardPeek
        href={`/card/${view.id}`}
        name={view.name}
        images={view.cardImages}
        className="relative block aspect-[488/680] overflow-hidden rounded-[4.75%/3.5%] bg-gradient-to-br from-purple-100 to-pink-100 shadow-[0_-2px_6px_rgba(0,0,0,0.35)] ring-pink-500 transition hover:ring-2 focus-visible:ring-2 dark:from-purple-950 dark:to-gray-900"
      >
        {src ? (
          <CardImage
            src={src}
            alt={view.name}
            fill
            sizes="(min-width: 1280px) 15vw, (min-width: 1024px) 18vw, (min-width: 768px) 24vw, (min-width: 480px) 32vw, 48vw"
            className="object-cover"
            unoptimized
          />
        ) : (
          <span className="block px-2 pt-2 text-sm font-semibold">{view.name}</span>
        )}
      </CardPeek>
      {count > 1 && (
        <span
          className="pointer-events-none absolute -left-1.5 top-[3%] rounded-full bg-pink-600 px-1.5 text-xs font-bold tabular-nums text-white shadow"
          aria-label={`${label} count`}
        >
          x{count}
        </span>
      )}
      {(copies || canAddMissing || canAddCopy) && (
        // Card-wide (taps pass through to the card), so the asterisk's list can
        // be card-wide too and stay on a phone's screen.
        <span className="pointer-events-none absolute -right-1.5 left-0 top-[3%] flex items-center justify-end gap-1 [&>*]:pointer-events-auto">
          {copies && owned && <PrintingMark row={row} entry={owned} count={count} handlers={handlers} onCard />}
          {copies && owned && <ElsewhereMark row={row} entry={owned} count={count} onCard />}
          {copies && <ProxyMark proxies={proxies} onCard />}
          {need > 0 && (handlers?.onAddMissing ?? handlers?.onManage) && (
            <AddMissingButton
              row={row}
              need={need}
              handlers={handlers}
              className={`rounded-full bg-red-600 px-1.5 text-xs font-bold tabular-nums text-white shadow ${addable}`}
              compact
            >
              +{need}
            </AddMissingButton>
          )}
          {canAddCopy && handlers && (
            <AddCopyButton
              row={row}
              handlers={handlers}
              className="rounded-full bg-gray-950/80 px-1.5 text-xs font-bold tabular-nums text-white shadow [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
            />
          )}
        </span>
      )}
    </li>
  );
}

/** Stacks by type when grouped, by mana value otherwise (lands in their own stack). */
function stacksFor<T extends Row>(rows: T[], grouped: boolean): { key: string; label: string; rows: T[] }[] {
  if (grouped) {
    return groupByType(rows).map(({ group, entries }) => ({
      key: group,
      label: CARD_TYPE_GROUP_LABELS[group],
      rows: entries,
    }));
  }
  const lands = rows.filter((row) => row.view.group === "lands");
  const byCost = new Map<number, T[]>();
  for (const row of rows) {
    if (row.view.group === "lands") continue;
    const cost = Math.min(Math.floor(row.view.manaValue), 7);
    byCost.set(cost, [...(byCost.get(cost) ?? []), row]);
  }
  const stacks = [...byCost.entries()]
    .sort(([a], [b]) => a - b)
    .map(([cost, inStack]) => ({ key: `mv${cost}`, label: cost === 7 ? "7+ mana" : `${cost} mana`, rows: inStack }));
  return lands.length > 0 ? [...stacks, { key: "lands", label: "Lands", rows: lands }] : stacks;
}

/**
 * Cards overlapped in stacks, like a deck builder's table: each card shows its
 * name and cost, and hovering (or tapping on a phone) shows the whole card.
 */
function StackedBoard({
  rows,
  grouped,
  format,
  board,
  size,
  ownership,
  handlers,
}: {
  rows: Row[];
  grouped: boolean;
  format: string;
  board: DeckBoard;
  size: CardSize;
  ownership?: Map<string, OwnershipEntry>;
  handlers?: Handlers;
}) {
  return (
    <div className={`grid items-start gap-x-3 gap-y-6 ${STACK_GRID[size]}`}>
      {stacksFor(rows, grouped).map((stack) => (
        <div
          key={stack.key}
          id={grouped ? typeAnchor(board, stack.key) : undefined}
          className="flex min-w-0 scroll-mt-36 flex-col gap-2"
        >
          <h4 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>
            {stack.label} ({total(stack.rows)})
          </h4>
          <ul className="flex flex-col" aria-label={stack.label}>
            {stack.rows.map((row) => (
              <StackedCard
                key={`${row.board}:${row.view.id}`}
                row={row}
                label={`${row.view.name} (${boardLabel(row.board, format)})`}
                owned={ownership?.get(row.view.id)}
                handlers={handlers}
              />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

type TypeJump = { id: string; label: string; count: number };

/**
 * The deck's card types as a short list on a wide screen; a click jumps to
 * that type's section. Folds down to its heading to get out of the way.
 */
function TypeNav({ types, onJump, onTop }: { types: TypeJump[]; onJump: (id: string) => void; onTop: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <nav aria-label="Card types" className="sticky top-36 hidden w-40 shrink-0 self-start xl:block">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="deck-type-nav"
        className="flex w-full items-center gap-2 px-2 py-1 text-sm font-semibold hover:text-pink-600 dark:hover:text-pink-300"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden className={`inline-block text-xs transition-transform ${open ? "" : "-rotate-90"}`}>
          &#9662;
        </span>
        Card types
      </button>
      <ul id="deck-type-nav" className={open ? "mt-1 flex flex-col" : "hidden"}>
        {types.map((type) => (
          <li key={type.id}>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-sm hover:bg-gray-100 hover:text-pink-600 dark:hover:bg-gray-800 dark:hover:text-pink-300"
              onClick={() => onJump(type.id)}
            >
              {type.label}
              <span className={`tabular-nums ${mutedText}`}>{type.count}</span>
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            className={`mt-2 w-full rounded px-2 py-1 text-left text-sm ${mutedText} hover:text-pink-600 dark:hover:text-pink-300`}
            onClick={onTop}
          >
            Scroll to top
          </button>
        </li>
      </ul>
    </nav>
  );
}

type CardRowsProps = {
  rows: Row[];
  view: RowView;
  format: string;
  editable: boolean;
  boards: DeckBoard[];
  ownership: Map<string, OwnershipEntry>;
  handlers: Handlers;
  cardImages: boolean;
  /** Spread the rows over columns on a wide screen (tight List view only). */
  columns?: boolean;
  /** Keep a short board (the commander) in one readable column. */
  oneColumn?: boolean;
  onPeek?: (card: PeekedCard | null) => void;
  /** The Cards view's card size, when the size control is on. */
  size?: CardSize;
};

const ITEMS = { cards: CardImageTile, art: ArtTile, list: ListRow } as const;
/** With whole cards on, the List view uses the tight row and goes into columns on wide screens. */
const ITEMS_WITH_IMAGES = { ...ITEMS, list: CompactListRow } as const;

const LAYOUTS: Record<RowView, string> = {
  cards: "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6",
  art: "grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4",
  list: "flex flex-col divide-y divide-gray-200 dark:divide-gray-800",
};
const LAYOUTS_WITH_IMAGES: Record<RowView, string> = { ...LAYOUTS, list: "flex flex-col" };
/** Columns for a List view that isn't grouped by type; grouped lists put whole groups in columns instead. */
// One column beside the preview on a small laptop, so names have room; two or three on wider screens.
const LIST_COLUMNS = "gap-x-6 md:columns-2 lg:columns-1 xl:columns-2 2xl:columns-3 [&>li]:break-inside-avoid";
const GROUP_COLUMNS = "gap-x-6 md:columns-2 lg:columns-1 xl:columns-2 2xl:columns-3";
/** With the card type list beside the preview there is less room, so each step gets one column fewer. */
const GROUP_COLUMNS_BESIDE_NAV = "gap-x-6 md:columns-2 lg:columns-1 2xl:columns-2";

/**
 * The wide-screen List view's left column: the commander as a whole card,
 * and the card you're hovering beside it. Stays put while the list scrolls.
 */
function PreviewPane({ commanders, peek }: { commanders: Row[]; peek: PeekedCard | null }) {
  const hasCommander = commanders.length > 0;
  return (
    <aside aria-label="Card preview" className="sticky top-36 hidden self-start lg:block">
      <div className="relative min-h-[360px] w-[340px]">
        {commanders.map((row) => (
          <div key={row.view.id} className="mb-3 flex w-[244px] flex-col gap-1">
            <Link href={`/card/${row.view.id}`} className="block">
              <Faces name={row.view.name} images={row.view.cardImages.slice(0, 1)} size="peek" />
            </Link>
            <span className="text-sm">
              <Price row={row} label={`${row.view.name} (Commander)`} />
            </span>
          </div>
        ))}
        {!hasCommander && !peek && (
          <p className={`w-[244px] pt-24 text-center text-sm ${mutedText}`}>Hover a card to see it here.</p>
        )}
        {peek && (
          <div
            role="tooltip"
            aria-label={`${peek.name} card`}
            // Over the lower part of the commander, like a card laid on top. Both faces of a
            // double-faced card fit side by side across the column.
            className={`pointer-events-none ${
              hasCommander ? `absolute top-[150px] ${peek.images.length > 1 ? "left-0" : "left-[96px]"}` : ""
            }`}
          >
            <Faces name={peek.name} images={peek.images.slice(0, 2)} size="pane" />
          </div>
        )}
      </div>
    </aside>
  );
}

/** On a phone the List view keeps the commander as a whole card above the list. */
function CommanderCards({ commanders }: { commanders: Row[] }) {
  if (commanders.length === 0) return null;
  return (
    <div className="flex gap-3 lg:hidden">
      {commanders.map((row) => (
        <Link key={row.view.id} href={`/card/${row.view.id}`} className="relative block aspect-[488/680] w-[min(244px,45vw)]">
          {row.view.cardImages[0] ? (
            <CardImage
              src={row.view.cardImages[0]}
              alt={row.view.name}
              fill
              sizes="244px"
              className="rounded-[4.75%/3.5%] object-cover shadow-xl"
              unoptimized
            />
          ) : (
            <span className="flex h-full items-center justify-center p-3 text-center font-semibold">{row.view.name}</span>
          )}
        </Link>
      ))}
    </div>
  );
}

function CardRows({
  rows,
  view,
  format,
  editable,
  boards,
  ownership,
  handlers,
  cardImages,
  columns = false,
  oneColumn = false,
  onPeek,
  size,
}: CardRowsProps) {
  const Item = (cardImages ? ITEMS_WITH_IMAGES : ITEMS)[view];
  const layout = view === "cards" && size ? CARD_GRID[size] : (cardImages ? LAYOUTS_WITH_IMAGES : LAYOUTS)[view];
  // Cards left on a sideboard the format doesn't have can be moved or taken
  // off, but not added to.
  const sideHandlers = sideboardRefusal(format) ? { ...handlers, onIncrement: undefined } : handlers;
  return (
    <ul className={columns ? `block ${oneColumn ? "max-w-xl" : LIST_COLUMNS}` : layout}>
      {rows.map((row) => (
        <Item
          key={`${row.board}:${row.view.id}`}
          row={row}
          label={`${row.view.name} (${boardLabel(row.board, format)})`}
          owned={ownership.get(row.view.id)}
          editable={editable}
          moveTargets={moveTargetsFor(boards, row.board, format)}
          format={format}
          handlers={row.board === "side" ? sideHandlers : handlers}
          cardImages={cardImages}
          onPeek={onPeek}
          showType={columns}
        />
      ))}
    </ul>
  );
}

/**
 * The deck's cards by board and type, as whole cards, art tiles or a dense
 * list, with search and sort.
 */
export default function DeckCardList({ cards, format, ownership, editable = true, ...handlers }: DeckCardListProps) {
  const [query, setQuery] = useState("");
  // Whole cards (Cards view, list pop-out) are behind a flag until Mat turns them on in production.
  const cardImages = isFeatureEnabled("deckCardImages");
  // The Stacked view and folding boards (issue 153) wait on their own flag.
  const stacks = cardImages && isFeatureEnabled("deckStacks");
  const views: DeckView[] = stacks
    ? ["cards", "stacked", "art", "list"]
    : cardImages
      ? ["cards", "art", "list"]
      : ["art", "list"];
  // Remembered in this browser, for every deck. With whole cards on, everyone
  // starts on Cards once (new key), then their own pick sticks.
  const [storedView, setView] = useStoredState<DeckView>(
    cardImages ? "deck:view:cards" : "deck:view",
    cardImages ? "cards" : "art",
    isDeckView,
  );
  const view: DeckView = views.includes(storedView) ? storedView : cardImages ? "cards" : "art";
  const [sort, setSort] = useStoredState<DeckSort>("deck:sort", "name", isDeckSort);
  const [grouped, setGrouped] = useStoredState<boolean>("deck:group", true, isBoolean);
  const [peek, setPeek] = useState<PeekedCard | null>(null);
  // Boards folded shut with their heading, e.g. a Commander deck's 99 while you look at the commander.
  const [collapsed, setCollapsed] = useState<DeckBoard[]>([]);
  const [size, setSize] = useStoredState<CardSize>("deck:size", "medium", isCardSize);
  const [ownFilter, setOwnFilter] = useStoredState<OwnFilter>("deck:own", "all", isOwnFilter);
  const top = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(
    () =>
      cards.map(({ card, count, board, finish, proxies }) => ({
        view: deckCardView(card),
        count,
        board,
        finish: isFinish(finish) ? finish : "nonfoil",
        printed: cardFinishes(card.finishes),
        proxies: Math.min(proxies ?? 0, count),
      })),
    [cards],
  );
  // The drawer's count for a row, when there is one, for "Cards I need" and "Cards I have".
  const { slotsFor } = handlers;
  // The ownership filter is part of the toolbar, which waits on the Stacked view's flag.
  const activeOwnFilter: OwnFilter = stacks && ownership.size > 0 ? ownFilter : "all";
  const shown = useMemo(() => {
    const rowMissing = (row: Row) => {
      const slots = slotsFor?.(row.view.id, row.board);
      return slots ? Math.max(0, row.count - slots.covered) : undefined;
    };
    return sortDeckEntries(
        rows.filter(
          (row) =>
            matchesQuery(row.view, query) &&
            passesOwnFilter(ownership.get(row.view.id), activeOwnFilter, rowMissing(row)),
        ),
        sort,
      );
  }, [rows, query, sort, ownership, activeOwnFilter, slotsFor]);
  const boards = boardsFor(
    format,
    rows.map((row) => row.board),
  );
  const filtered = query.trim() !== "" || activeOwnFilter !== "all";
  const rowView: RowView = view === "stacked" ? "cards" : view;
  const common = {
    view: rowView,
    format,
    editable,
    boards,
    ownership,
    handlers,
    cardImages,
    size: stacks ? size : undefined,
  };
  const sized = stacks && (view === "cards" || view === "stacked");
  // The type list follows the main deck (or whatever board there is), when cards are grouped by type.
  const navBoard: DeckBoard = shown.some((row) => row.board === "main") ? "main" : (shown[0]?.board ?? "main");
  const types: TypeJump[] =
    stacks && grouped
      ? groupByType(shown.filter((row) => row.board === navBoard)).map(({ group, entries }) => ({
          id: typeAnchor(navBoard, group),
          label: CARD_TYPE_GROUP_LABELS[group],
          count: total(entries),
        }))
      : [];
  const jump = (id: string) => {
    setCollapsed(collapsed.filter((b) => b !== navBoard));
    // After the board unfolds, so the section has somewhere to be.
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const toTop = () => top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const tightList = cardImages && view === "list";
  const commanders = rows.filter((row) => row.board === "commander");
  const listCommon = tightList ? { ...common, onPeek: setPeek } : common;

  return (
    <div className="flex flex-col gap-6">
      <div ref={top} className="flex scroll-mt-36 flex-col gap-2" role="search" aria-label="Find cards in this deck">
        <div
          className={`flex flex-wrap items-center gap-2 ${
            stacks ? "rounded-xl border border-gray-200 p-2 dark:border-gray-800" : ""
          }`}
        >
          <input
            type="search"
            aria-label="Search this deck"
            {...searchInputProps}
            placeholder="Search by name, type or text"
            className={`${textInput} min-w-[12rem] flex-1`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <span className={mutedText}>Sort</span>
            <select
              className={selectInput}
              value={sort}
              onChange={(e) => {
                if (isDeckSort(e.target.value)) setSort(e.target.value);
              }}
            >
              {DECK_SORTS.map((option) => (
                <option key={option} value={option}>
                  {DECK_SORT_LABELS[option]}
                </option>
              ))}
            </select>
          </label>
          {stacks && ownership.size > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className={mutedText}>Show</span>
              <select
                className={selectInput}
                value={ownFilter}
                onChange={(e) => {
                  if (isOwnFilter(e.target.value)) setOwnFilter(e.target.value);
                }}
              >
                {OWN_FILTERS.map((option) => (
                  <option key={option} value={option}>
                    {OWN_FILTER_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" aria-pressed={grouped} className={chip(grouped)} onClick={() => setGrouped(!grouped)}>
            Group by type
          </button>
          <div
            className="inline-flex rounded-full border border-gray-300 p-0.5 dark:border-gray-700"
            role="group"
            aria-label="View"
          >
            {views.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                  view === option
                    ? "bg-pink-600 text-white"
                    : "text-gray-700 hover:text-pink-600 dark:text-gray-300 dark:hover:text-pink-300"
                }`}
              >
                {DECK_VIEW_LABELS[option]}
              </button>
            ))}
          </div>
          {sized && (
            <div
              className="inline-flex rounded-full border border-gray-300 p-0.5 dark:border-gray-700"
              role="group"
              aria-label="Card size"
            >
              {CARD_SIZES.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={size === option}
                  aria-label={CARD_SIZE_NAMES[option]}
                  title={CARD_SIZE_NAMES[option]}
                  onClick={() => setSize(option)}
                  className={`rounded-full px-2.5 py-1 text-sm font-medium transition ${
                    size === option
                      ? "bg-pink-600 text-white"
                      : "text-gray-700 hover:text-pink-600 dark:text-gray-300 dark:hover:text-pink-300"
                  }`}
                >
                  {CARD_SIZE_LABELS[option]}
                </button>
              ))}
            </div>
          )}
          {types.length > 0 && (
            // The wide screen has the type list beside the deck instead.
            <select
              aria-label="Jump to a card type"
              className={`${selectInput} w-auto xl:hidden`}
              value=""
              onChange={(e) => {
                if (e.target.value) jump(e.target.value);
              }}
            >
              <option value="" disabled>
                Jump to
              </option>
              {types.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label} ({type.count})
                </option>
              ))}
            </select>
          )}
        </div>
        {filtered && (
          <p className={`text-sm ${mutedText}`} aria-live="polite">
            Showing {shown.length} of {rows.length}
            {" · "}
            <button
              type="button"
              className="font-semibold text-pink-600 underline dark:text-pink-300"
              onClick={() => {
                setQuery("");
                setOwnFilter("all");
              }}
            >
              {query.trim() !== "" ? "Clear search" : "Show all cards"}
            </button>
          </p>
        )}
      </div>

      {filtered && shown.length === 0 && <p className={mutedText}>No cards match.</p>}

      <div className={types.length > 0 ? "flex gap-6" : "contents"}>
        {types.length > 0 && <TypeNav types={types} onJump={jump} onTop={toTop} />}
        <div className={types.length > 0 ? "flex min-w-0 flex-1 flex-col gap-6" : "contents"}>
      {tightList && <CommanderCards commanders={commanders} />}

      <div className={tightList ? "flex gap-8" : "contents"}>
        {tightList && <PreviewPane commanders={commanders} peek={peek} />}
        <div className={tightList ? "flex min-w-0 flex-1 flex-col gap-6" : "contents"}>
      {BOARD_ORDER.map((board) => {
        const boardRows = shown.filter((row) => row.board === board);
        if (boardRows.length === 0) return null;
        const label = boardLabel(board, format);
        const folded = collapsed.includes(board);

        return (
          <section key={board} aria-label={label} className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">
              {stacks ? (
                <button
                  type="button"
                  aria-expanded={!folded}
                  aria-controls={`deck-board-${board}`}
                  className="inline-flex items-center gap-2 hover:text-pink-600 dark:hover:text-pink-300"
                  onClick={() => setCollapsed(folded ? collapsed.filter((b) => b !== board) : [...collapsed, board])}
                >
                  <span aria-hidden className={`inline-block text-sm transition-transform ${folded ? "-rotate-90" : ""}`}>
                    &#9662;
                  </span>
                  {label} <span className={`font-normal ${mutedText}`}>({total(boardRows)})</span>
                </button>
              ) : (
                <>
                  {label} <span className={`font-normal ${mutedText}`}>({total(boardRows)})</span>
                </>
              )}
            </h3>
            {board === "side" && sideboardRefusal(format) && (
              <p className={`-mt-2 text-sm ${mutedText}`}>
                {sideboardRefusal(format)}. These cards aren&apos;t counted: move them into the deck or take them out.
              </p>
            )}
            {/* A class, not the hidden attribute, which Tailwind's flex would override. */}
            <div id={`deck-board-${board}`} className={folded ? "hidden" : "contents"}>
            {view === "stacked" ? (
              <StackedBoard
                rows={boardRows}
                grouped={grouped}
                format={format}
                board={board}
                size={size}
                ownership={ownership}
                handlers={handlers}
              />
            ) : grouped && !(tightList && board === "commander") ? (
              <div className={tightList ? (types.length > 0 ? GROUP_COLUMNS_BESIDE_NAV : GROUP_COLUMNS) : "flex flex-col gap-3"}>
                {groupByType(boardRows).map(({ group, entries }) => (
                  <div
                    key={group}
                    id={typeAnchor(board, group)}
                    className={`flex scroll-mt-36 flex-col ${tightList ? "mb-5 break-inside-avoid gap-1 last:mb-0" : "gap-2"}`}
                  >
                    {tightList ? (
                      <h4 className="px-2 text-sm font-semibold">
                        {CARD_TYPE_GROUP_LABELS[group]} <span className={`font-normal ${mutedText}`}>({total(entries)})</span>
                      </h4>
                    ) : (
                      <h4 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>
                        {CARD_TYPE_GROUP_LABELS[group]} ({total(entries)})
                      </h4>
                    )}
                    <CardRows rows={entries} {...listCommon} />
                  </div>
                ))}
              </div>
            ) : (
              <CardRows rows={boardRows} {...listCommon} columns={tightList} oneColumn={board === "commander"} />
            )}
            </div>
          </section>
        );
      })}
        </div>
      </div>
        </div>
      </div>
    </div>
  );
}
