"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import Spinner from "~/components/Spinner";
import { chip, iconButton, RARITY_TEXT, textInput } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { api } from "~/utils/api";
import { smallImageUrl } from "~/utils/cardImage";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import { boardLabel, deckCardImages } from "~/utils/deck/deckCardView";
import CardPeek from "./CardPeek";
import { searchInputProps } from "~/components/searchInputProps";

type DeckAddPanelProps = {
  /** The deck's format, for board names. */
  format: string;
  /** The boards to offer, in order (see boardsFor). */
  boards: DeckBoard[];
  /** Copies of each card in the deck on any board, by card id. */
  inDeck: Map<string, number>;
  /** Adds one copy; resolves once the deck has it, rejects if the add failed. */
  onAdd: (cardId: string, board: DeckBoard) => Promise<unknown>;
  /** Takes back one copy added from this panel. */
  onUndo: (cardId: string, board: DeckBoard) => void;
  onClose: () => void;
};

type Added = { key: number; cardId: string; name: string; board: DeckBoard };

const SEARCH_DELAY_MS = 300;
const RESULTS = 24;
const RECENT = 5;

/**
 * Card search that stays beside the deck (a bottom sheet on a phone), so you
 * can add card after card to whichever board you picked.
 */
export default function DeckAddPanel({ format, boards, inDeck, onAdd, onUndo, onClose }: DeckAddPanelProps) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [board, setBoard] = useState<DeckBoard>("main");
  // Cards added since the panel opened, newest first, so a mis-tap is easy to take back.
  const [added, setAdded] = useState<Added[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Mirrors `input` so an add that lands later can tell whether the box changed meanwhile.
  const inputNow = useRef(input);
  useEffect(() => {
    inputNow.current = input;
  }, [input]);

  useEffect(() => {
    const timer = setTimeout(() => setName(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const search = api.card.search.useQuery(
    { name, limit: RESULTS },
    { enabled: name.length >= 2, keepPreviousData: true, staleTime: 60_000 },
  );
  const results = name.length >= 2 ? (search.data?.items ?? []) : [];
  const picked = boards.includes(board) ? board : "main";

  function add(cardId: string, cardName: string) {
    const typed = input;
    const key = nextKey;
    setAdded((current) => [{ key, cardId, name: cardName, board: picked }, ...current]);
    setNextKey((current) => current + 1);
    // Keep the box focused so the next card can be typed straight away.
    inputRef.current?.focus();
    onAdd(cardId, picked).then(
      () => {
        // Clear only if nothing new was typed while the add was in flight.
        if (inputNow.current === typed) {
          setInput("");
          setName("");
        }
      },
      () => {
        // Failed add: keep the search so it can be tried again, and drop it from Just added.
        setAdded((current) => current.filter((item) => item.key !== key));
      },
    );
  }

  function undo(item: Added) {
    onUndo(item.cardId, item.board);
    setAdded((current) => current.filter(({ key }) => key !== item.key));
  }

  return (
    <aside
      aria-label="Add cards"
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[75vh] flex-col gap-3 rounded-t-2xl border-t border-gray-200 bg-white p-4 shadow-2xl lg:sticky lg:top-36 lg:z-0 lg:max-h-[calc(100vh-10rem)] lg:rounded-2xl lg:border lg:shadow-sm dark:border-gray-800 dark:bg-gray-950"
    >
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
            aria-pressed={picked === option}
            className={chip(picked === option)}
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
        placeholder="Type a card name"
        className={textInput}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />

      {added.length > 0 && (
        <section aria-label="Just added" className="flex flex-col gap-1">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>
            Just added <span role="status">({added.length})</span>
          </h3>
          <ul className="flex flex-col gap-1">
            {added.slice(0, RECENT).map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  {item.name}
                  <span className={mutedText}> to {boardLabel(item.board, format)}</span>
                </span>
                <button
                  type="button"
                  className="shrink-0 text-xs font-semibold text-pink-600 underline dark:text-pink-300"
                  aria-label={`Undo adding ${item.name}`}
                  onClick={() => undo(item)}
                >
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {name.length < 2 ? (
          <p className={`text-sm ${mutedText}`}>Search by name. Each tap adds one copy.</p>
        ) : search.isError ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            Couldn&apos;t search right now. Try again.
          </p>
        ) : search.isFetching && results.length === 0 ? (
          <Spinner label={`Searching for ${name}`} />
        ) : results.length === 0 ? (
          <p className={`text-sm ${mutedText}`}>No cards called &ldquo;{name}&rdquo;.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {results.map((card) => {
              const image = smallImageUrl(card);
              const faces = deckCardImages(card);
              const have = inDeck.get(card.id) ?? 0;
              return (
                <li key={card.id} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-gray-50 dark:hover:bg-gray-900">
                  {/* Hover (or tap on a phone) shows the whole card, like the deck list. */}
                  <CardPeek href={`/card/${card.id}`} name={card.name} images={faces} className="shrink-0">
                    {image ? (
                      <Image src={image} width={49} height={68} alt={card.name} className="rounded" unoptimized />
                    ) : (
                      <span className="block h-[68px] w-[49px] rounded bg-gray-200 dark:bg-gray-800" />
                    )}
                  </CardPeek>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <CardPeek
                      href={`/card/${card.id}`}
                      name={card.name}
                      images={faces}
                      className="truncate font-semibold hover:text-pink-600 dark:hover:text-pink-300"
                    >
                      {card.name}
                    </CardPeek>
                    <span
                      className={`truncate text-xs font-semibold uppercase ${RARITY_TEXT[card.rarity ?? "common"] ?? ""}`}
                      title={card.set_name ?? undefined}
                    >
                      {card.set} · {card.collector_number}
                      <span className={`font-normal normal-case ${mutedText}`}> {card.set_name}</span>
                    </span>
                    <span className={`text-xs ${have > 0 ? "font-semibold text-pink-700 dark:text-pink-300" : mutedText}`}>
                      {have > 0 ? `In deck ${have}` : "Not in this deck"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${iconButton} shrink-0`}
                    aria-label={`Add ${card.name} (${card.set?.toUpperCase()} ${card.collector_number}) to ${boardLabel(picked, format)}`}
                    onClick={() => add(card.id, card.name)}
                  >
                    +
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
