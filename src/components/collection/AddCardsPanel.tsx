"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AddCardPicker, { type NameKeys, type PickedName } from "~/components/AddCardPicker";
import { mutedText } from "~/components/home/styles";
import { iconButton, textInput } from "./ui";
import { searchInputProps } from "~/components/searchInputProps";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { type Finish } from "~/utils/price";
import { useLockPageScroll } from "~/utils/useLockPageScroll";
import { useSheetAboveKeyboard } from "~/utils/useSheetAboveKeyboard";
import { useSwipeDownToClose } from "~/utils/useSwipeDownToClose";

type AddCardsPanelProps = {
  collectionId: string;
  /** Copies of each card already in the collection, by card id. */
  owned: Map<string, number>;
  /** Without a finish the server adds the card's usual one. */
  onAdd: (cardId: string, finish?: Finish) => void;
  onClose: () => void;
};

const SEARCH_DELAY_MS = 300;

/**
 * Card search that stays put beside the collection (a bottom sheet on a
 * phone), so you can add card after card without losing your place.
 */
export default function AddCardsPanel({ collectionId, owned, onAdd, onClose }: AddCardsPanelProps) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<PickedName | null>(null);
  // How many copies were added since the panel opened; the collection lists them.
  const [added, setAdded] = useState(0);
  // Arrow keys and Enter in the box move through the names (forgiving search).
  const keys = useRef<NameKeys | null>(null);
  const suggest = isFeatureEnabled("addSuggest");

  // On a phone the page behind the panel stays put; bigger screens can still scroll it.
  useLockPageScroll();
  // On a phone or tablet the panel is a sheet: swipe it down to close it.
  const swipeRef = useSwipeDownToClose(onClose);
  // And with the keyboard up it sits right on top of it, so the search box stays in view.
  const keyboardRef = useSheetAboveKeyboard();
  const sheetRef = useCallback(
    (el: HTMLElement | null) => {
      swipeRef(el);
      keyboardRef(el);
    },
    [swipeRef, keyboardRef],
  );

  // Read by the search delay without re-running it when a printing is picked.
  const pickedNow = useRef(picked);
  useEffect(() => {
    pickedNow.current = picked;
  }, [picked]);

  useEffect(() => {
    const typed = input.trim();
    // A box emptied by an add (below) keeps the last search, so "All names"
    // still goes back to it.
    if (typed === "" && pickedNow.current) return;
    const timer = setTimeout(() => setName(typed), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);

  // Each add empties the box, on every device, ready for the next name, while
  // the printings stay up so + again adds another copy (Mat, Dec 19: "the
  // search staying is fine, but the input not clearing is a bummer").
  useEffect(() => {
    if (added > 0) setInput("");
  }, [added]);

  return (
    <aside
      ref={sheetRef}
      aria-label="Add cards"
      className="fixed inset-x-0 bottom-0 z-40 flex h-[75vh] flex-col gap-3 rounded-t-2xl border-t border-gray-200 bg-white p-4 shadow-2xl lg:sticky lg:top-36 lg:z-0 lg:h-auto lg:max-h-[calc(100vh-10rem)] lg:rounded-2xl lg:border lg:shadow-sm dark:border-gray-800 dark:bg-gray-950"
    >
      {/* The sheet's handle: a hint that it swipes down. */}
      <span aria-hidden className="-mb-1 -mt-2 block h-1 w-10 self-center rounded-full bg-gray-300 lg:hidden dark:bg-gray-700" />
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Add cards</h2>
        <button type="button" className={iconButton} aria-label="Close add cards" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        type="search"
        autoFocus
        aria-label="Card name"
        {...searchInputProps}
        placeholder="Card name, or set and number"
        className={textInput}
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          setPicked(null);
        }}
        onKeyDown={(e) => {
          if (suggest && keys.current?.(e.key)) e.preventDefault();
        }}
      />
      <div className="flex items-center justify-between gap-2 text-sm">
        <Link
          href={`/scan?collection=${encodeURIComponent(collectionId)}`}
          className="font-semibold text-pink-600 underline dark:text-pink-300"
        >
          Scan cards instead
        </Link>
        {added > 0 && (
          <span className={mutedText} role="status">
            Added {added} {added === 1 ? "card" : "cards"}
          </span>
        )}
      </div>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {/* Adding keeps the printing list up, so + again adds another copy. */}
        <AddCardPicker
          query={name}
          picked={picked}
          onPick={setPicked}
          hint={`Type a card name, then pick the printing. "swiftfoot cma" or "cma 233" finds a set's printing.`}
          countOf={(cardId) => {
            const have = owned.get(cardId) ?? 0;
            return { text: have > 0 ? `You have ${have}` : "Not in this collection", strong: false };
          }}
          addLabel={(card) => `Add ${card.name} (${card.set?.toUpperCase()} ${card.collector_number})`}
          onAdd={(card) => {
            onAdd(card.id);
            setAdded((current) => current + 1);
          }}
          elsewhere={isFeatureEnabled("deckCopies") ? {} : undefined}
          suggest={suggest ? {} : undefined}
          keys={keys}
          onAddFinish={
            isFeatureEnabled("splitFinishes")
              ? (card, finish) => {
                  onAdd(card.id, finish);
                  setAdded((current) => current + 1);
                }
              : undefined
          }
        />
      </div>
    </aside>
  );
}
