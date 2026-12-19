"use client";

import Image from "next/image";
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
   * When set, a printing that comes in more than one finish also gets a
   * button for each finish past the usual one ("Foil"), to add it in that
   * finish (issue 182). The + adds the usual finish, and comes first.
   */
  onAddFinish?: (card: PrintingRow, finish: Finish) => void;
};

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
  return <Names query={query} onPick={onPick} />;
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

function Names({ query, onPick }: { query: string; onPick: (picked: PickedName) => void }) {
  const names = api.card.addNames.useInfiniteQuery(
    { q: query },
    { getNextPageParam: (last) => last.nextCursor ?? undefined, keepPreviousData: true, staleTime: 60_000 },
  );
  const rows = names.data?.pages.flatMap((page) => page.items) ?? [];

  if (names.isError) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        Couldn&apos;t search right now. Try again.
      </p>
    );
  }
  if (names.isFetching && rows.length === 0) return <Spinner label={`Searching for ${query}`} />;
  if (rows.length === 0) return <p className={`text-sm ${mutedText}`}>No cards called &ldquo;{query}&rdquo;.</p>;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1" aria-label="Card names">
        {rows.map((row) => {
          const where = row.set ? `${row.set.toUpperCase()}${row.number ? ` ${row.number}` : ""}` : null;
          return (
            <li key={row.key} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-gray-50 dark:hover:bg-gray-900">
              <Thumb card={row.card} />
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                aria-label={`Pick a printing of ${row.name}${where ? ` from ${where}` : ""}`}
                onClick={() => onPick({ name: row.name, set: row.set, number: row.number })}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{row.name}</span>
                  <span className={`text-xs ${mutedText}`}>
                    {where ? `${where} · ` : ""}
                    {row.printings} {row.printings === 1 ? "printing" : "printings"}
                  </span>
                </span>
                <span aria-hidden className={`text-lg ${mutedText}`}>
                  ›
                </span>
              </button>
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
