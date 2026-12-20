"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import Spinner from "~/components/Spinner";
import { iconButton, RARITY_TEXT } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import CardPeek from "~/components/deck/CardPeek";
import { api, type RouterOutputs } from "~/utils/api";
import { smallImageUrl } from "~/utils/cardImage";
import { deckCardImages } from "~/utils/deck/deckCardView";
import { ownedElsewhereLabel } from "~/utils/ownedLabel";
import { cardFinishes, defaultFinish, finishLabel, type Finish } from "~/utils/price";

/** card.owned takes at most 200 ids (OWNED_MAX_CARDS on the server). */
const OWNED_MAX_CARDS = 200;

export type PrintingRow = RouterOutputs["card"]["printings"]["items"][number];

/** A card name picked in the first step, and the set or number it was narrowed to. */
export type PickedName = { name: string; set: string | null; number: string | null };

type AddCardPickerProps = {
  /** What was typed, once the typing settles. Under 2 characters shows the hint. */
  query: string;
  picked: PickedName | null;
  onPick: (picked: PickedName | null) => void;
  /** The line under a printing, like "In deck 2"; strong when it should stand out. */
  countOf: (cardId: string) => { text: string; strong: boolean };
  /** The add button's label, for screen readers and tests. */
  addLabel: (card: PrintingRow) => string;
  onAdd: (card: PrintingRow) => void;
  /** Shown before anything is typed. */
  hint: string;
  /**
   * When set, each printing also says how many you own and which decks hold
   * them ("Own 2 · in Burn (built)"), leaving out the deck named here.
   */
  elsewhere?: { skipDeckId?: string };
  /**
   * The forgiving search (addSuggest flag): names spelled a bit off, your own
   * cards first, and with a deck's format, the cards legal in it first.
   */
  suggest?: { format?: string; formatLabel?: string };
  /**
   * Set by the names list so the search box can move through it: arrow keys
   * pick a row, Enter opens it (the first row if none is picked). Returns
   * whether it used the key.
   */
  keys?: MutableRefObject<NameKeys | null>;
  /**
   * When set, a printing that comes in more than one finish also gets a
   * button for each finish past the usual one ("Foil"), to add it in that
   * finish (issue 182). The + adds the usual finish, and comes first.
   */
  onAddFinish?: (card: PrintingRow, finish: Finish) => void;
};

/** Hands a key pressed in the search box to the names list. */
export type NameKeys = (key: string) => boolean;

/**
 * The add panels' search, in two steps: one row per card name (closest match
 * first), then that card's printings, newest first, to add from.
 */
export default function AddCardPicker({
  query,
  picked,
  onPick,
  countOf,
  addLabel,
  onAdd,
  hint,
  elsewhere,
  suggest,
  keys,
  onAddFinish,
}: AddCardPickerProps) {
  if (picked) {
    return (
      <Printings
        picked={picked}
        onPick={onPick}
        countOf={countOf}
        addLabel={addLabel}
        onAdd={onAdd}
        elsewhere={elsewhere}
        onAddFinish={onAddFinish}
      />
    );
  }
  if (query.length < 2) return <p className={`text-sm ${mutedText}`}>{hint}</p>;
  return <Names query={query} onPick={onPick} suggest={suggest} keys={keys} />;
}

const moreButton =
  "self-center rounded-full border border-gray-300 px-4 py-1.5 text-sm font-semibold hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:hover:bg-gray-900";

function Thumb({ card }: { card: PrintingRow }) {
  const image = smallImageUrl(card);
  return (
    // Hover (or tap on a phone) shows the whole card, like the deck list.
    <CardPeek href={`/card/${card.id}`} name={card.name} images={deckCardImages(card)} className="shrink-0">
      {image ? (
        <Image src={image} width={49} height={68} alt={card.name} className="rounded" unoptimized />
      ) : (
        <span className="block h-[68px] w-[49px] rounded bg-gray-200 dark:bg-gray-800" />
      )}
    </CardPeek>
  );
}

/** The set's symbol, colored by rarity (shape tells the set, color the rarity). */
function SetSymbol({ set, rarity }: { set: string | null; rarity: string | null }) {
  if (!set) return null;
  const mask = `url(/api/set-symbol/${encodeURIComponent(set)})`;
  return (
    <span
      aria-hidden
      className={`inline-block h-4 w-4 shrink-0 bg-current ${RARITY_TEXT[rarity ?? "common"] ?? ""}`}
      style={{
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    />
  );
}

const sectionLabel = `px-1.5 pt-1 text-xs font-semibold uppercase tracking-wide ${mutedText}`;

function Names({
  query,
  onPick,
  suggest,
  keys,
}: {
  query: string;
  onPick: (picked: PickedName) => void;
  suggest?: AddCardPickerProps["suggest"];
  keys?: AddCardPickerProps["keys"];
}) {
  const names = api.card.addNames.useInfiniteQuery(
    suggest ? { q: query, suggest: true, format: suggest.format } : { q: query },
    {
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      keepPreviousData: true,
      // Your own cards change as you add, so the forgiving search goes stale sooner.
      staleTime: suggest ? 10_000 : 60_000,
    },
  );
  const rows = names.data?.pages.flatMap((page) => page.items) ?? [];

  // The row the arrow keys are on; -1 is none. A new search starts over.
  const [active, setActive] = useState(-1);
  useEffect(() => setActive(-1), [query]);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    if (active >= 0) rowRefs.current[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (row: (typeof rows)[number]) => onPick({ name: row.name, set: row.set, number: row.number });
  const latest = useRef({ rows, active, pick });
  useEffect(() => {
    latest.current = { rows, active, pick };
  });
  useEffect(() => {
    if (!keys) return;
    keys.current = (key) => {
      const { rows: list, active: at, pick: choose } = latest.current;
      if (list.length === 0) return false;
      if (key === "ArrowDown") {
        setActive(Math.min(at + 1, list.length - 1));
        return true;
      }
      if (key === "ArrowUp") {
        setActive(Math.max(at - 1, -1));
        return true;
      }
      if (key === "Enter") {
        const row = list[at] ?? list[0];
        if (!row) return false;
        choose(row);
        return true;
      }
      if (key === "Escape" && at >= 0) {
        setActive(-1);
        return true;
      }
      return false;
    };
    return () => {
      keys.current = null;
    };
  }, [keys]);

  if (names.isError) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        Couldn&apos;t search right now. Try again.
      </p>
    );
  }
  if (names.isFetching && rows.length === 0) return <Spinner label={`Searching for ${query}`} />;
  if (rows.length === 0) return <p className={`text-sm ${mutedText}`}>No cards called &ldquo;{query}&rdquo;.</p>;

  // Section labels only when some of the names are yours.
  const showSections = rows.some((row) => row.yours);

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1" aria-label="Card names">
        {rows.map((row, index) => {
          const where = row.set ? `${row.set.toUpperCase()}${row.number ? ` ${row.number}` : ""}` : null;
          const yours = row.yours;
          const previousYours = index > 0 && rows[index - 1]!.yours;
          const heading = showSections && (index === 0 || yours !== previousYours) ? (yours ? "Your cards" : "All cards") : null;
          const notLegal = suggest?.formatLabel && row.legal === false;
          return (
            <li
              key={row.key}
              ref={(node) => {
                rowRefs.current[index] = node;
              }}
              className={`flex flex-col rounded-xl ${index === active ? "bg-pink-50 ring-1 ring-pink-300 dark:bg-pink-950 dark:ring-pink-800" : ""}`}
            >
              {heading && <span className={sectionLabel}>{heading}</span>}
              <span className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-gray-50 dark:hover:bg-gray-900">
                <Thumb card={row.card} />
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  aria-label={`Pick a printing of ${row.name}${where ? ` from ${where}` : ""}`}
                  aria-current={index === active ? "true" : undefined}
                  onClick={() => pick(row)}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{row.name}</span>
                    <span className={`text-xs ${mutedText}`}>
                      {where ? `${where} · ` : ""}
                      {row.printings} {row.printings === 1 ? "printing" : "printings"}
                      {notLegal ? ` · Not legal in ${suggest?.formatLabel}` : ""}
                    </span>
                  </span>
                  <span aria-hidden className={`text-lg ${mutedText}`}>
                    ›
                  </span>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {names.hasNextPage && (
        <button type="button" className={moreButton} disabled={names.isFetchingNextPage} onClick={() => void names.fetchNextPage()}>
          {names.isFetchingNextPage ? "Loading…" : "Show more names"}
        </button>
      )}
    </div>
  );
}

function Printings({
  picked,
  onPick,
  countOf,
  addLabel,
  onAdd,
  elsewhere,
  onAddFinish,
}: {
  picked: PickedName;
  onPick: (picked: PickedName | null) => void;
  countOf: AddCardPickerProps["countOf"];
  addLabel: AddCardPickerProps["addLabel"];
  onAdd: AddCardPickerProps["onAdd"];
  elsewhere: AddCardPickerProps["elsewhere"];
  onAddFinish: AddCardPickerProps["onAddFinish"];
}) {
  const printings = api.card.printings.useInfiniteQuery(
    { name: picked.name, set: picked.set, number: picked.number },
    { getNextPageParam: (last) => last.nextCursor ?? undefined, staleTime: 60_000 },
  );
  const rows = printings.data?.pages.flatMap((page) => page.items) ?? [];
  const owned = api.card.owned.useQuery(
    { cardIds: rows.slice(0, OWNED_MAX_CARDS).map((card) => card.id) },
    { enabled: elsewhere !== undefined && rows.length > 0, keepPreviousData: true, staleTime: 30_000 },
  );
  const narrowed = picked.set ? `${picked.set.toUpperCase()}${picked.number ? ` ${picked.number}` : ""}` : null;

  return (
    <section aria-label={`Printings of ${picked.name}`} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="shrink-0 text-sm font-semibold text-pink-600 underline dark:text-pink-300"
          onClick={() => onPick(null)}
        >
          ← All names
        </button>
      </div>
      <h3 className="font-semibold">{picked.name}</h3>
      {narrowed && (
        <p className={`text-xs ${mutedText}`}>
          Only {narrowed}.{" "}
          <button
            type="button"
            className="font-semibold text-pink-600 underline dark:text-pink-300"
            onClick={() => onPick({ name: picked.name, set: null, number: null })}
          >
            Show every printing
          </button>
        </p>
      )}

      {printings.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Couldn&apos;t load printings right now. Try again.
        </p>
      ) : printings.isLoading ? (
        <Spinner label={`Loading printings of ${picked.name}`} />
      ) : rows.length === 0 ? (
        <p className={`text-sm ${mutedText}`}>No printings found.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((card) => {
            const count = countOf(card.id);
            return (
              <li key={card.id} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-gray-50 dark:hover:bg-gray-900">
                <Thumb card={card} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={`flex items-center gap-1.5 truncate text-xs font-semibold uppercase ${mutedText}`}
                    title={card.set_name ?? undefined}
                  >
                    <SetSymbol set={card.set} rarity={card.rarity} />
                    {card.set} · {card.collector_number}
                  </span>
                  <span className="truncate text-sm">{card.set_name}</span>
                  <span className={`text-xs ${count.strong ? "font-semibold text-pink-700 dark:text-pink-300" : mutedText}`}>
                    {card.released_at ? `${card.released_at.slice(0, 4)} · ` : ""}
                    {count.text}
                  </span>
                  {elsewhere && owned.data?.[card.id] && (
                    <span className={`truncate text-xs ${mutedText}`}>
                      {ownedElsewhereLabel(owned.data[card.id], elsewhere.skipDeckId)}
                    </span>
                  )}
                </div>
                {/* + Foil sits under the +, so every row's + lines up on a phone. */}
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <button
                    type="button"
                    className={`${iconButton} shrink-0`}
                    aria-label={addLabel(card)}
                    onClick={() => onAdd(card)}
                  >
                    +
                  </button>
                  {onAddFinish &&
                    cardFinishes(card.finishes)
                      .filter((finish) => finish !== defaultFinish(card.finishes))
                      .map((finish) => (
                        <button
                          key={finish}
                          type="button"
                          className="shrink-0 whitespace-nowrap rounded-full border border-pink-300 px-2 py-0.5 text-xs font-semibold text-pink-700 hover:bg-pink-50 dark:border-pink-800 dark:text-pink-300 dark:hover:bg-pink-950"
                          aria-label={`${addLabel(card)} as ${finishLabel(finish).toLowerCase()}`}
                          onClick={() => onAddFinish(card, finish)}
                        >
                          + {finishLabel(finish)}
                        </button>
                      ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {printings.hasNextPage && (
        <button
          type="button"
          className={moreButton}
          disabled={printings.isFetchingNextPage}
          onClick={() => void printings.fetchNextPage()}
        >
          {printings.isFetchingNextPage ? "Loading…" : "Show more printings"}
        </button>
      )}
    </section>
  );
}
