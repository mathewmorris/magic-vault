"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import AddCardPicker, { type NameKeys, type PickedName, type PrintingRow } from "~/components/AddCardPicker";
import { chip, iconButton, textInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { FORMAT_LABELS, isDeckFormat, type DeckBoard } from "~/utils/deck/checkDeck";
import { usedLine } from "~/utils/copies/messages";
import { boardLabel } from "~/utils/deck/deckCardView";
import { searchInputProps } from "~/components/searchInputProps";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { useLockPageScroll } from "~/utils/useLockPageScroll";
import { useSheetAboveKeyboard } from "~/utils/useSheetAboveKeyboard";
import { useSwipeDownToClose } from "~/utils/useSwipeDownToClose";

type DeckAddPanelProps = {
  /** The deck's format, for board names. */
  format: string;
  /** The boards to offer, in order (see boardsFor). */
  boards: DeckBoard[];
  /** Copies of each card in the deck on any board, by card id. */
  inDeck: Map<string, number>;
  /** Adds one copy; resolves once the deck has it, rejects if the add failed. */
  onAdd: (cardId: string, board: DeckBoard) => Promise<{ copies?: AddedCopies }>;
  /** Takes back one copy added from this panel, with the copy of yours it used. */
  onUndo: (cardId: string, board: DeckBoard, copies?: AddedCopies) => void;
  onClose: () => void;
  /** This deck's id, so the "which decks hold it" line can leave it out. */
  deckId?: string;
};

/** What the add did with your real copies (issue 206). Left out while that's off. */
type AddedCopies = { actionId: string | null; used: string[]; freed: string[]; elsewhere: string[] };

type LastAdded = { key: number; cardId: string; label: string; board: DeckBoard; copies?: AddedCopies };

const SEARCH_DELAY_MS = 300;

/** "Lightning Bolt (SLD 901)": the printing, as the add line names it. */
function printingLabel(card: PrintingRow) {
  return `${card.name} (${card.set?.toUpperCase() ?? "?"} ${card.collector_number ?? ""})`.replace(" )", ")");
}

/**
 * Card search that stays beside the deck (a bottom sheet on a phone): pick a
 * card name, then the printing, and it goes on whichever board you picked.
 */
export default function DeckAddPanel({ format, boards, inDeck, onAdd, onUndo, onClose, deckId }: DeckAddPanelProps) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<PickedName | null>(null);
  const [board, setBoard] = useState<DeckBoard>("main");
  // The last add, on one line with an Undo. The deck itself lists everything added.
  const [last, setLast] = useState<LastAdded | null>(null);
  const nextKey = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Arrow keys and Enter in the box move through the names (forgiving search).
  const keys = useRef<NameKeys | null>(null);
  const suggest = isFeatureEnabled("addSuggest");
  // Mirrors `input` so a failed add can tell whether the box changed meanwhile.
  const inputNow = useRef(input);
  useEffect(() => {
    inputNow.current = input;
  }, [input]);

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

  useEffect(() => {
    const timer = setTimeout(() => setName(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const target = boards.includes(board) ? board : "main";

  function add(card: PrintingRow) {
    const typed = input;
    const wasPicked = picked;
    const key = nextKey.current++;
    setLast({ key, cardId: card.id, label: printingLabel(card), board: target });
    // Empty the box on the tap itself, before the server answers, and only then
    // focus it. Waiting for the answer left a gap where a phone keyboard could
    // touch the box (finishing a word, putting it back on focus), and then the
    // box never cleared on phones (Reid, Dec 19). Clearing before focus also
    // keeps the keyboard from picking the old word back up.
    flushSync(() => {
      setInput("");
      setName("");
      setPicked(null);
    });
    inputNow.current = "";
    // Keep the box focused so the next card can be typed straight away.
    inputRef.current?.focus();
    onAdd(card.id, target).then(({ copies }) => {
      if (copies) setLast((current) => (current?.key === key ? { ...current, copies } : current));
    }, () => {
      // Failed add: put the search back so it can be tried again, unless
      // something new was typed meanwhile.
      setLast((current) => (current?.key === key ? null : current));
      if (inputNow.current === "") {
        setInput(typed);
        setName(typed.trim());
        setPicked(wasPicked);
      }
    });
  }

  function undo(item: LastAdded) {
    onUndo(item.cardId, item.board, item.copies);
    setLast(null);
  }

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

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Add to">
        <span className={`text-sm ${mutedText}`}>Add to</span>
        {boards.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={target === option}
            className={chip(target === option)}
            onClick={() => setBoard(option)}
          >
            {boardLabel(option, format)}
          </button>
        ))}
      </div>

      <input
        type="search"
        autoFocus
        ref={inputRef}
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

      <div role="status" className={`min-h-[1.25rem] text-sm ${mutedText}`}>
        <p className="flex items-baseline gap-1.5">
        {last && (
          <>
            <span className="min-w-0 truncate" title={`Added ${last.label} to ${boardLabel(last.board, format)}.`}>
              Added {last.label} to {boardLabel(last.board, format)}.
            </span>
            <button
              type="button"
              className="shrink-0 font-semibold text-pink-600 underline dark:text-pink-300"
              aria-label={`Undo adding ${last.label}`}
              onClick={() => undo(last)}
            >
              Undo
            </button>
          </>
        )}
        </p>
        {last?.copies && <p data-testid="add-panel-copy">{usedLine(last.copies)}</p>}
      </div>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        <AddCardPicker
          query={name}
          picked={picked}
          onPick={setPicked}
          hint={`Type a card name, then pick the printing. "swiftfoot cma" or "cma 233" finds a set's printing.`}
          countOf={(cardId) => {
            const have = inDeck.get(cardId) ?? 0;
            return { text: have > 0 ? `In deck ${have}` : "Not in this deck", strong: have > 0 };
          }}
          addLabel={(card) => `Add ${printingLabel(card)} to ${boardLabel(target, format)}`}
          onAdd={add}
          elsewhere={isFeatureEnabled("deckCopies") ? { skipDeckId: deckId } : undefined}
          suggest={suggest ? { format, formatLabel: isDeckFormat(format) ? FORMAT_LABELS[format] : undefined } : undefined}
          keys={keys}
        />
      </div>
    </aside>
  );
}
