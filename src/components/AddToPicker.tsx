"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { chip, iconButton } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { hasSideboard } from "~/utils/deck/deckCardView";

export type AddToTarget = "both" | "collections" | "decks";
export type AddToBoard = "main" | "side";

type AddToPickerProps = {
  cardId: string;
  cardName: string;
  /** Which lists the picker offers. Defaults to both. */
  show?: AddToTarget;
  /** Text on the button that opens the picker. */
  label?: string;
  /** Classes for that button. Defaults to a small outlined pill. */
  triggerClassName?: string;
};

const BOARD_LABELS: Record<AddToBoard, string> = { main: "Main", side: "Sideboard" };

/** Width of the floating panel on wider screens, in px (w-72). */
const PANEL_WIDTH = 288;
/** Below this window width the panel is a bottom sheet instead. */
const SHEET_BELOW = 640;
const GAP = 8;

const smallTrigger =
  "inline-flex items-center gap-1 rounded-full border border-gray-300 px-2.5 py-1 text-xs font-semibold text-gray-800 transition hover:border-pink-500 hover:text-pink-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 dark:border-gray-600 dark:text-gray-200 dark:hover:text-pink-300";

const rowButton =
  "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm text-gray-900 transition hover:bg-pink-50 focus:bg-pink-50 focus:outline-none disabled:opacity-50 dark:text-gray-100 dark:hover:bg-gray-900 dark:focus:bg-gray-900";

type Position = { top: number; left: number } | "sheet";

// useLayoutEffect warns when it runs on the server; the panel only opens in the browser.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Where the panel goes: under the button (or over it near the bottom), kept on screen. */
function placePanel(trigger: HTMLElement, panelHeight: number): Position {
  if (window.innerWidth < SHEET_BELOW) return "sheet";
  const box = trigger.getBoundingClientRect();
  const left = Math.min(Math.max(GAP, box.right - PANEL_WIDTH), window.innerWidth - PANEL_WIDTH - GAP);
  const below = box.bottom + GAP;
  const top = below + panelHeight > window.innerHeight - GAP ? Math.max(GAP, box.top - GAP - panelHeight) : below;
  return { top, left };
}

/**
 * A button that opens a small picker for adding one copy of a card to one
 * of your collections or decks (main or sideboard), with a toast saying
 * where it went. Only render it for a signed-in user.
 */
export default function AddToPicker({
  cardId,
  cardName,
  show = "both",
  label = "Add",
  triggerClassName = smallTrigger,
}: AddToPickerProps) {
  const [open, setOpen] = useState(false);
  const [board, setBoard] = useState<AddToBoard>("main");
  const [position, setPosition] = useState<Position>("sheet");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const toast = useToast();
  const utils = api.useUtils();

  const showCollections = show !== "decks";
  const showDecks = show !== "collections";
  const collections = api.collection.getAll.useQuery(undefined, {
    enabled: open && showCollections,
    staleTime: 30_000,
  });
  const decks = api.deck.getAll.useQuery(undefined, { enabled: open && showDecks, staleTime: 30_000 });
  // Commander decks have no sideboard, so they drop out of the list while it's picked.
  const sideDecks = (decks.data ?? []).filter((deck) => board !== "side" || hasSideboard(deck.format));

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const added = (where: string) => {
    toast.success(`Added ${cardName} to ${where}`);
    void utils.card.owned.invalidate();
    void utils.card.copiesByPrinting.invalidate();
    void utils.collection.invalidate();
    void utils.deck.invalidate();
    close();
  };
  const failed = () => toast.error(`Couldn't add ${cardName}. Try again.`);

  const addToCollection = api.collection.addCard.useMutation({ onError: failed });
  const addToDeck = api.deck.addCard.useMutation({ onError: failed });
  const pending = addToCollection.isLoading || addToDeck.isLoading;

  // Place the panel before it paints, and keep it with its button while the
  // page scrolls or its lists load.
  useBrowserLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (triggerRef.current) setPosition(placePanel(triggerRef.current, panelRef.current?.offsetHeight ?? 320));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, collections.data, decks.data]);

  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  // Escape or a tap anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      const inside = Boolean(panelRef.current?.contains(target)) || Boolean(triggerRef.current?.contains(target));
      if (inside) return;
      close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close]);

  const sheet = position === "sheet";
  const panel = (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      style={sheet ? undefined : { top: position.top, left: position.left, width: PANEL_WIDTH }}
      className={`fixed z-50 flex max-h-[70vh] flex-col gap-3 overflow-y-auto border border-gray-200 bg-white p-4 text-gray-900 shadow-2xl focus:outline-none dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100 ${
        sheet ? "inset-x-0 bottom-0 rounded-t-2xl" : "rounded-2xl"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="min-w-0 truncate font-semibold">
          Add {cardName}
        </h2>
        <button type="button" className={`${iconButton} shrink-0`} aria-label="Close" onClick={() => close()}>
          ×
        </button>
      </div>

      {showCollections && (
        <section className="flex flex-col gap-1" aria-label="Collections">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Collections</h3>
          {collections.isLoading ? (
            <p className={`text-sm ${mutedText}`}>Loading your collections...</p>
          ) : collections.isError ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Couldn&apos;t load your collections.
            </p>
          ) : (collections.data ?? []).length === 0 ? (
            <p className={`text-sm ${mutedText}`}>
              No collections yet.{" "}
              <Link href="/collection/create" className="font-semibold text-pink-600 underline dark:text-pink-300">
                Make one
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col">
              {(collections.data ?? []).map((collection) => {
                const name = collection.name ?? "Untitled collection";
                return (
                  <li key={collection.id}>
                    <button
                      type="button"
                      className={rowButton}
                      disabled={pending}
                      onClick={() =>
                        addToCollection.mutate(
                          { collectionId: collection.id, cardId },
                          { onSuccess: () => added(name) },
                        )
                      }
                    >
                      <span className="min-w-0 truncate">{name}</span>
                      <span aria-hidden className="text-pink-600 dark:text-pink-300">+</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {showDecks && (
        <section className="flex flex-col gap-1" aria-label="Decks">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Decks</h3>
            <div className="flex gap-1" role="group" aria-label="Board">
              {(["main", "side"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={board === option}
                  className={`${chip(board === option)} px-2.5 py-0.5 text-xs`}
                  onClick={() => setBoard(option)}
                >
                  {BOARD_LABELS[option]}
                </button>
              ))}
            </div>
          </div>
          {decks.isLoading ? (
            <p className={`text-sm ${mutedText}`}>Loading your decks...</p>
          ) : decks.isError ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Couldn&apos;t load your decks.
            </p>
          ) : (decks.data ?? []).length > 0 && sideDecks.length === 0 ? (
            <p className={`text-sm ${mutedText}`}>None of your decks play with a sideboard.</p>
          ) : (decks.data ?? []).length === 0 ? (
            <p className={`text-sm ${mutedText}`}>
              No decks yet.{" "}
              <Link href="/decks" className="font-semibold text-pink-600 underline dark:text-pink-300">
                Start one
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col">
              {sideDecks.map((deck) => (
                <li key={deck.id}>
                  <button
                    type="button"
                    className={rowButton}
                    disabled={pending}
                    onClick={() =>
                      addToDeck.mutate(
                        { deckId: deck.id, cardId, board },
                        { onSuccess: () => added(board === "side" ? `${deck.name} (sideboard)` : deck.name) },
                      )
                    }
                  >
                    <span className="min-w-0 truncate">{deck.name}</span>
                    <span aria-hidden className="text-pink-600 dark:text-pink-300">+</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label === "Add" ? `Add ${cardName}` : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {label}
      </button>
      {open && createPortal(panel, document.body)}
    </>
  );
}
