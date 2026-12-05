"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { chip, iconButton, selectInput, textInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import ManaSymbols from "~/components/ManaSymbols";
import { CardImage } from "~/components/deck/CardBack";
import { type RouterOutputs } from "~/utils/api";
import { CARD_TYPE_GROUP_LABELS } from "~/utils/deck/cardType";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import {
  boardLabel,
  boardsFor,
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
import { type OwnershipEntry } from "~/utils/deck/ownership";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { cardFinishes, formatUsd, isFinish, type Finish } from "~/utils/price";
import { useStoredState } from "~/utils/useStoredState";
import CardPeek, { Faces, type PeekedCard } from "./CardPeek";

export type DeckCardEntry = RouterOutputs["deck"]["getById"]["cards"][number];

export type DeckView = "cards" | "art" | "list";
const DECK_VIEW_LABELS: Record<DeckView, string> = { cards: "Cards", art: "Art", list: "List" };
const isDeckView = (value: unknown): value is DeckView => value === "cards" || value === "art" || value === "list";
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const BOARD_ORDER: DeckBoard[] = ["commander", "main", "side"];

type Handlers = {
  disabled?: boolean;
  onIncrement: (cardId: string, board: DeckBoard) => void;
  onDecrement: (cardId: string, board: DeckBoard) => void;
  /** Moves every copy of the card from one board to another. */
  onMove: (cardId: string, from: DeckBoard, to: DeckBoard) => void;
  /** Marks the entry foil, etched or not. Left out, the row menu has no finish buttons. */
  onSetFinish?: (cardId: string, board: DeckBoard, finish: Finish) => void;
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
function OwnedBadge({ entry, count }: { entry: OwnershipEntry | undefined; count: number }) {
  if (!entry) return null;
  const covered = Math.min(entry.owned, count);
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
        covered === count
          ? "bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-400"
          : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
      }`}
      title={`You own ${entry.owned} in your collections, in any printing`}
    >
      own {covered} of {count}
    </span>
  );
}

function Price({ row, label }: { row: Row; label: string }) {
  const { priceCents } = row.view;
  return (
    <span className="shrink-0 text-sm font-semibold tabular-nums" aria-label={`${label} price`}>
      {priceCents === null ? (
        <span className={`font-normal ${mutedText}`}>no price</span>
      ) : row.count > 1 ? (
        <>
          {formatUsd(priceCents)}
          <span className={`font-normal ${mutedText}`}> each</span>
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
    <div className="flex flex-wrap items-center gap-2">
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
        <button
          type="button"
          className={iconButton}
          aria-label={`Add one ${label}`}
          disabled={disabled}
          onClick={() => onIncrement(view.id, board)}
        >
          +
        </button>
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
        <div className="flex flex-wrap items-center gap-2">
          {!editable && (
            <span className="text-sm font-semibold tabular-nums" aria-label={`${label} count`}>
              x{count}
            </span>
          )}
          <OwnedBadge entry={owned} count={count} />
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
            <Price row={row} label={label} />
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
        <div className="flex items-center justify-between gap-2">
          <OwnedBadge entry={owned} count={row.count} />
          <span className="ml-auto">
            <Price row={row} label={label} />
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
          <OwnedBadge entry={owned} count={row.count} />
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
      <button
        type="button"
        className={iconButton}
        aria-label={`Add one ${label}`}
        disabled={disabled}
        onClick={() => onIncrement(view.id, board)}
      >
        +
      </button>
    </div>
  );
}

/** Only the shortfall: nothing when you own enough, a small red "need N" when you don't. */
function NeedBadge({ entry, count }: { entry: OwnershipEntry | undefined; count: number }) {
  if (!entry) return null;
  const need = count - Math.min(entry.owned, count);
  if (need <= 0) return null;
  return (
    <span
      className="shrink-0 text-xs font-semibold text-red-600 dark:text-red-400"
      title={`You own ${entry.owned} in your collections, in any printing`}
    >
      need {need}
    </span>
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
    <li className="flex break-inside-avoid items-center gap-2 rounded px-2 py-1 odd:bg-gray-100/80 hover:bg-pink-50 dark:odd:bg-white/[0.04] dark:hover:bg-pink-950/40">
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
            <NeedBadge entry={owned} count={count} />
            <Price row={row} label={label} />
          </span>
        </div>
        {showType && view.typeLine && <span className={`min-w-0 truncate text-xs ${mutedText}`}>{view.typeLine}</span>}
      </div>
      {editable && <RowMenu row={row} label={label} moveTargets={moveTargets} format={format} handlers={handlers} />}
    </li>
  );
}

type CardRowsProps = {
  rows: Row[];
  view: DeckView;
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
};

const ITEMS = { cards: CardImageTile, art: ArtTile, list: ListRow } as const;
/** With whole cards on, the List view uses the tight row and goes into columns on wide screens. */
const ITEMS_WITH_IMAGES = { ...ITEMS, list: CompactListRow } as const;

const LAYOUTS: Record<DeckView, string> = {
  cards: "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6",
  art: "grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4",
  list: "flex flex-col divide-y divide-gray-200 dark:divide-gray-800",
};
const LAYOUTS_WITH_IMAGES: Record<DeckView, string> = { ...LAYOUTS, list: "flex flex-col" };
/** Columns for a List view that isn't grouped by type; grouped lists put whole groups in columns instead. */
// One column beside the preview on a small laptop, so names have room; two or three on wider screens.
const LIST_COLUMNS = "gap-x-6 md:columns-2 lg:columns-1 xl:columns-2 2xl:columns-3 [&>li]:break-inside-avoid";
const GROUP_COLUMNS = "gap-x-6 md:columns-2 lg:columns-1 xl:columns-2 2xl:columns-3";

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
}: CardRowsProps) {
  const Item = (cardImages ? ITEMS_WITH_IMAGES : ITEMS)[view];
  const layout = (cardImages ? LAYOUTS_WITH_IMAGES : LAYOUTS)[view];
  return (
    <ul className={columns ? `block ${oneColumn ? "max-w-xl" : LIST_COLUMNS}` : layout}>
      {rows.map((row) => (
        <Item
          key={`${row.board}:${row.view.id}`}
          row={row}
          label={`${row.view.name} (${boardLabel(row.board, format)})`}
          owned={ownership.get(row.view.id)}
          editable={editable}
          moveTargets={boards.filter((board) => board !== row.board)}
          format={format}
          handlers={handlers}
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
  const views: DeckView[] = cardImages ? ["cards", "art", "list"] : ["art", "list"];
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

  const rows = useMemo<Row[]>(
    () =>
      cards.map(({ card, count, board, finish }) => ({
        view: deckCardView(card),
        count,
        board,
        finish: isFinish(finish) ? finish : "nonfoil",
        printed: cardFinishes(card.finishes),
      })),
    [cards],
  );
  const shown = useMemo(
    () => sortDeckEntries(rows.filter((row) => matchesQuery(row.view, query)), sort),
    [rows, query, sort],
  );
  const boards = boardsFor(
    format,
    rows.map((row) => row.board),
  );
  const filtered = query.trim() !== "";
  const common = { view, format, editable, boards, ownership, handlers, cardImages };
  const tightList = cardImages && view === "list";
  const commanders = rows.filter((row) => row.board === "commander");
  const listCommon = tightList ? { ...common, onPeek: setPeek } : common;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2" role="search" aria-label="Find cards in this deck">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label="Search this deck"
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
        </div>
        {filtered && (
          <p className={`text-sm ${mutedText}`} aria-live="polite">
            Showing {shown.length} of {rows.length}
            {" · "}
            <button
              type="button"
              className="font-semibold text-pink-600 underline dark:text-pink-300"
              onClick={() => setQuery("")}
            >
              Clear search
            </button>
          </p>
        )}
      </div>

      {filtered && shown.length === 0 && <p className={mutedText}>No cards match.</p>}

      {tightList && <CommanderCards commanders={commanders} />}

      <div className={tightList ? "flex gap-8" : "contents"}>
        {tightList && <PreviewPane commanders={commanders} peek={peek} />}
        <div className={tightList ? "flex min-w-0 flex-1 flex-col gap-6" : "contents"}>
      {BOARD_ORDER.map((board) => {
        const boardRows = shown.filter((row) => row.board === board);
        if (boardRows.length === 0) return null;
        const label = boardLabel(board, format);

        return (
          <section key={board} aria-label={label} className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">
              {label} <span className={`font-normal ${mutedText}`}>({total(boardRows)})</span>
            </h3>
            {grouped && !(tightList && board === "commander") ? (
              <div className={tightList ? GROUP_COLUMNS : "flex flex-col gap-3"}>
                {groupByType(boardRows).map(({ group, entries }) => (
                  <div
                    key={group}
                    className={`flex flex-col ${tightList ? "mb-5 break-inside-avoid gap-1 last:mb-0" : "gap-2"}`}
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
          </section>
        );
      })}
        </div>
      </div>
    </div>
  );
}
