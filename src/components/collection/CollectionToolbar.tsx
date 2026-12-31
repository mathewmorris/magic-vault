"use client";

import { mutedText } from "~/components/home/styles";
import {
  COLOR_FILTERS,
  COLOR_NAMES,
  hasFilters,
  isSort,
  NO_FILTERS,
  RARITIES,
  RARITY_LABELS,
  SORT_LABELS,
  SORTS,
  type ColorFilter,
  type Filters,
  type Sort,
} from "~/utils/collectionView";
import CardTypeSelect from "~/components/CardTypeSelect";
import { type CardTypeGroup } from "~/utils/deck/cardType";
import { chip, COLOR_SWATCH, selectInput, textInput } from "./ui";
import { searchInputProps } from "~/components/searchInputProps";

export type View = "art" | "cards";

type CollectionToolbarProps = {
  filters: Filters;
  onFiltersChange: (filters: Filters) => void;
  sort: Sort;
  onSortChange: (sort: Sort) => void;
  /** The card types in this collection, for the type filter. */
  types: CardTypeGroup[];
  view: View;
  onViewChange: (view: View) => void;
  shown: number;
  total: number;
};

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((value) => value !== item) : [...list, item];
}

/** Search, sort, filters and the art/card view switch for the card grid. */
export default function CollectionToolbar({
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  types,
  view,
  onViewChange,
  shown,
  total,
}: CollectionToolbarProps) {
  const filtered = hasFilters(filters);

  return (
    <div className="flex flex-col gap-3" role="search" aria-label="Find cards in this collection">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Search this collection"
          {...searchInputProps}
          placeholder="Search by name, type or set"
          className={`${textInput} min-w-[12rem] flex-1`}
          value={filters.query}
          onChange={(e) => onFiltersChange({ ...filters, query: e.target.value })}
        />
        <label className="flex items-center gap-2 text-sm">
          <span className={mutedText}>Sort</span>
          <select
            className={selectInput}
            value={sort}
            onChange={(e) => {
              if (isSort(e.target.value)) onSortChange(e.target.value);
            }}
          >
            {SORTS.map((option) => (
              <option key={option} value={option}>
                {SORT_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <CardTypeSelect types={types} value={filters.type} onChange={(type) => onFiltersChange({ ...filters, type })} />
        <div className="inline-flex rounded-full border border-gray-300 p-0.5 dark:border-gray-700" role="group" aria-label="View">
          {(["art", "cards"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => onViewChange(option)}
              className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                view === option
                  ? "bg-pink-600 text-white"
                  : "text-gray-700 hover:text-pink-600 dark:text-gray-300 dark:hover:text-pink-300"
              }`}
            >
              {option === "art" ? "Art" : "Cards"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {COLOR_FILTERS.map((color: ColorFilter) => {
          const on = filters.colors.includes(color);
          return (
            <button
              key={color}
              type="button"
              aria-pressed={on}
              className={chip(on)}
              onClick={() => onFiltersChange({ ...filters, colors: toggle(filters.colors, color) })}
            >
              <span className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} aria-hidden />
              {COLOR_NAMES[color]}
            </button>
          );
        })}
        <span className="mx-1 hidden h-5 w-px bg-gray-300 sm:inline-block dark:bg-gray-700" aria-hidden />
        {RARITIES.map((rarity) => {
          const on = filters.rarities.includes(rarity);
          return (
            <button
              key={rarity}
              type="button"
              aria-pressed={on}
              className={chip(on)}
              onClick={() => onFiltersChange({ ...filters, rarities: toggle(filters.rarities, rarity) })}
            >
              {RARITY_LABELS[rarity]}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={filters.foilsOnly}
          className={chip(filters.foilsOnly)}
          onClick={() => onFiltersChange({ ...filters, foilsOnly: !filters.foilsOnly })}
        >
          Foils only
        </button>
      </div>

      <p className={`text-sm ${mutedText}`} aria-live="polite">
        {filtered ? `Showing ${shown} of ${total}` : `${total} ${total === 1 ? "entry" : "entries"}`}
        {filtered && (
          <>
            {" · "}
            <button type="button" className="font-semibold text-pink-600 underline dark:text-pink-300" onClick={() => onFiltersChange(NO_FILTERS)}>
              Clear filters
            </button>
          </>
        )}
      </p>
    </div>
  );
}
