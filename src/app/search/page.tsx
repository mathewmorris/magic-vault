"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Suspense, useEffect, useState } from "react";
import AddToPicker from "~/components/AddToPicker";
import { chip, RARITY_TEXT, selectInput, textInput } from "~/components/collection/ui";
import { mutedText, primaryAction } from "~/components/home/styles";
import SearchFilters from "~/components/SearchFilters";
import Spinner from "~/components/Spinner";
import { api, type RouterOutputs } from "~/utils/api";
import { smallImageUrl } from "~/utils/cardImage";
import { inDecksLabel, ownedLabel } from "~/utils/ownedLabel";
import { finishLabel, formatUsd, printingPrices } from "~/utils/price";
import { appendTerms } from "~/utils/search/filterTerms";
import {
  isSearchSort,
  MAX_QUERY_LENGTH,
  parsePageParam,
  SEARCH_SORTS,
  searchHref,
  SORT_LABELS,
  type SearchSort,
} from "~/utils/search/searchOptions";
import { searchInputProps } from "~/components/searchInputProps";

type SearchCard = RouterOutputs["card"]["searchAdvanced"]["items"][number];
type Ownership = RouterOutputs["card"]["owned"][string];

const SYNTAX_EXAMPLES: { example: string; meaning: string }[] = [
  { example: 'bolt  "lightning bolt"', meaning: "Name contains a word or a phrase" },
  { example: "-goblin", meaning: "A leading - leaves matches out" },
  { example: "c:rg  c=u  c<=wub  c:c  c:m", meaning: "Colors: at least, exactly, at most, colorless, multicolor" },
  { example: "id:wub", meaning: "Color identity within these colors (for Commander)" },
  { example: 't:creature  t:"legendary goblin"', meaning: "Type line contains" },
  { example: 'o:flying  o:"draw a card"', meaning: "Rules text contains" },
  { example: "mv=3  mv>=5  cmc<2", meaning: "Mana value" },
  { example: "r:mythic  r>=rare", meaning: "Rarity (common, uncommon, rare, special, mythic, bonus)" },
  { example: "s:lea  e:dmu", meaning: "Set code" },
  { example: "f:modern  banned:legacy  restricted:vintage", meaning: "Format legality" },
];

const linkClass = "font-semibold text-pink-600 underline hover:text-pink-500 dark:text-pink-300";

function SyntaxHelp() {
  return (
    <details className="rounded-2xl border border-gray-200 bg-white p-4 text-sm shadow-sm dark:border-gray-800 dark:bg-gray-950/60 dark:shadow-none">
      <summary className="cursor-pointer font-semibold">Search syntax help</summary>
      <div className="mt-3 grid gap-3">
        <p className={mutedText}>
          Every term has to match. This is a subset of{" "}
          <a href="https://scryfall.com/docs/syntax" className={linkClass} target="_blank" rel="noreferrer">
            Scryfall&apos;s search syntax
          </a>
          ; anything it doesn&apos;t understand shows up as a warning.
        </p>
        <div className="overflow-x-auto">
          <table className="text-left">
            <tbody>
              {SYNTAX_EXAMPLES.map(({ example, meaning }) => (
                <tr key={example} className="align-top">
                  <td className="whitespace-pre py-1 pr-4 font-mono text-gray-900 dark:text-gray-100">{example}</td>
                  <td className={`py-1 ${mutedText}`}>{meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

/** One copy's price for the tile: non-foil when there is one, else the first finish that has a price. */
function tilePrice(card: SearchCard): string | null {
  const prices = printingPrices(card.prices, card.finishes);
  const priced =
    prices.find((price) => price.finish === "nonfoil" && price.cents !== null) ??
    prices.find((price) => price.cents !== null);
  const cents = priced?.cents ?? null;
  if (!priced || cents === null) return null;
  return priced.finish === "nonfoil" ? formatUsd(cents) : `${finishLabel(priced.finish)} ${formatUsd(cents)}`;
}

/** "LEA · 161", colored by rarity like the set symbol. */
function SetBadge({ card }: { card: SearchCard }) {
  if (!card.set) return null;
  const rarity = card.rarity ?? "common";
  return (
    <span
      className={`truncate text-xs font-semibold uppercase tracking-wide ${RARITY_TEXT[rarity] ?? RARITY_TEXT.common}`}
      title={[card.set_name, card.rarity].filter(Boolean).join(", ")}
    >
      {card.set}
      {card.collector_number && <span className="font-normal"> · {card.collector_number}</span>}
    </span>
  );
}

function CardTile({ card, signedIn, owned }: { card: SearchCard; signedIn: boolean; owned?: Ownership }) {
  const image = smallImageUrl(card);
  const price = tilePrice(card);
  const have = ownedLabel(owned);
  const decks = inDecksLabel(owned);

  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-gray-200 bg-white p-2 shadow-sm transition hover:shadow-md dark:border-gray-800 dark:bg-gray-950 dark:hover:border-purple-700">
      <Link href={`/card/${card.id}`} aria-label={card.name} className="block">
        {image ? (
          <Image
            src={image}
            width={146}
            height={204}
            alt=""
            className="h-auto w-full rounded-lg"
            // Scryfall's small images are already 146 x 204.
            unoptimized
          />
        ) : (
          <span className="flex aspect-[146/204] w-full items-center justify-center rounded-lg bg-gray-200 p-2 text-center font-semibold dark:bg-gray-800">
            {card.name}
          </span>
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-1 pb-1">
        <Link
          href={`/card/${card.id}`}
          className="truncate text-sm font-semibold leading-tight hover:text-pink-600 dark:hover:text-pink-300"
          title={card.name}
        >
          {card.name}
        </Link>
        <div className="flex items-center justify-between gap-2">
          <SetBadge card={card} />
          <span className="shrink-0 text-sm font-semibold tabular-nums">
            {price ?? <span className={`text-xs font-normal ${mutedText}`}>no price</span>}
          </span>
        </div>
        {signedIn && (
          <div className="mt-auto flex items-end justify-between gap-2 pt-1">
            <p className={`min-w-0 text-xs leading-tight ${mutedText}`}>
              {have && <span className="block font-semibold text-gray-800 dark:text-gray-200">{have}</span>}
              {decks && <span className="block">{decks}</span>}
            </p>
            <AddToPicker cardId={card.id} cardName={card.name} />
          </div>
        )}
      </div>
    </li>
  );
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const signedIn = status === "authenticated";
  const q = searchParams?.get("q") ?? "";
  const sortParam = searchParams?.get("sort");
  const sort: SearchSort = isSearchSort(sortParam) ? sortParam : "name";
  const page = parsePageParam(searchParams?.get("page"));

  const [draft, setDraft] = useState(q);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Keep the box in step with the URL (back/forward, links, filters).
  useEffect(() => {
    setDraft(q);
  }, [q]);

  const query = q.trim().slice(0, MAX_QUERY_LENGTH);
  const search = api.card.searchAdvanced.useQuery(
    { q: query, sort, page },
    { enabled: query !== "", keepPreviousData: true },
  );

  const go = (next: { q: string; sort?: SearchSort; page?: number }) =>
    router.push(searchHref({ sort, ...next }));

  const result = query ? search.data : undefined;
  const items = result?.items ?? [];

  const owned = api.card.owned.useQuery(
    { cardIds: items.map((card) => card.id) },
    { enabled: signedIn && items.length > 0, keepPreviousData: true, staleTime: 30_000 },
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold">Card search</h1>
        <p className={mutedText}>Every card, by name, color, type, rules text and more.</p>
      </header>

      <form
        role="search"
        aria-label="Card search"
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: draft, page: 1 });
        }}
      >
        <input
          type="search"
          aria-label="Search cards"
          {...searchInputProps}
          className={`${textInput} min-w-[16rem] flex-1 py-3 text-base`}
          placeholder='e.g. goblin c:r mv<=2 or o:"draw a card" f:commander'
          maxLength={MAX_QUERY_LENGTH}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className={primaryAction}>
          Search
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={chip(filtersOpen)}
            aria-expanded={filtersOpen}
            aria-controls="search-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            {filtersOpen ? "Hide filters" : "Filters"}
          </button>
          <label className="flex items-center gap-2 text-sm">
            <span className={mutedText}>Sort</span>
            <select
              aria-label="Sort by"
              className={selectInput}
              value={sort}
              onChange={(e) => {
                const next = e.target.value;
                if (isSearchSort(next)) go({ q, sort: next, page: 1 });
              }}
            >
              {SEARCH_SORTS.map((option) => (
                <option key={option} value={option}>
                  {SORT_LABELS[option]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </form>

      {filtersOpen && (
        <div id="search-filters">
          <SearchFilters onApply={(terms) => go({ q: appendTerms(draft, terms), page: 1 })} />
        </div>
      )}

      <SyntaxHelp />

      {result && result.warnings.length > 0 && (
        <ul className="list-inside list-disc rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          {result.warnings.map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      )}

      {!query && (
        <p className={mutedText}>
          Search every card by name, color, type, rules text and more. Try{" "}
          <Link href={searchHref({ q: "t:dragon r:mythic" })} className={linkClass}>
            t:dragon r:mythic
          </Link>
          .
        </p>
      )}

      {search.isError && (
        <p role="alert" className="text-red-600 dark:text-red-400">
          Something went wrong with that search. Try again in a bit.
        </p>
      )}

      {query && search.isLoading && <Spinner label="Searching for cards" />}

      {result && items.length === 0 && (
        <p className={mutedText}>{page > 1 ? "No more cards for this search." : "No cards match that search."}</p>
      )}

      {items.length > 0 && (
        <ul
          aria-label="Search results"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
        >
          {items.map((card) => (
            <CardTile key={card.id} card={card} signedIn={signedIn} owned={owned.data?.[card.id]} />
          ))}
        </ul>
      )}

      {result && (page > 1 || result.hasMore) && (
        <nav aria-label="Search pages" className="flex items-center justify-center gap-4">
          {page > 1 && (
            <Link href={searchHref({ q, sort, page: page - 1 })} className={linkClass}>
              Previous
            </Link>
          )}
          <span className={mutedText}>Page {page}</span>
          {result.hasMore && (
            <Link href={searchHref({ q, sort, page: page + 1 })} className={linkClass}>
              Next
            </Link>
          )}
        </nav>
      )}

      <p className={`text-xs ${mutedText}`}>
        Card data and images come from{" "}
        <a href="https://scryfall.com" className="underline" target="_blank" rel="noreferrer">
          Scryfall
        </a>
        .
      </p>
    </div>
  );
}

export default function SearchPage() {
  // useSearchParams needs a Suspense boundary so the page can still be
  // prerendered.
  return (
    <Suspense fallback={<Spinner label="Loading search" />}>
      <SearchContent />
    </Suspense>
  );
}
