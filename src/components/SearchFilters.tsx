"use client";

import { useState } from "react";
import { chip, COLOR_SWATCH, selectInput, textInput } from "~/components/collection/ui";
import { mutedText, primaryAction, secondaryAction } from "~/components/home/styles";
import {
  EMPTY_FILTERS,
  filterTerms,
  type ColorMode,
  type SearchFilters as Filters,
} from "~/utils/search/filterTerms";
import { COLOR_ORDER, FORMATS, RARITY_ORDER, type Color } from "~/utils/search/parseQuery";
import { searchInputProps } from "~/components/searchInputProps";

const COLOR_LABELS: Record<Color, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  including: "Including these colors",
  exactly: "Exactly these colors",
  atMost: "At most these colors",
};

const legendClass = `mb-1.5 text-xs font-semibold uppercase tracking-wide ${mutedText}`;

const capitalize = (word: string) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`;

type ColorPickerProps = {
  legend: string;
  value: Color[];
  onChange: (colors: Color[]) => void;
};

function ColorPicker({ legend, value, onChange }: ColorPickerProps) {
  return (
    <fieldset>
      <legend className={legendClass}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {COLOR_ORDER.map((color) => {
          const on = value.includes(color);
          return (
            <button
              key={color}
              type="button"
              aria-pressed={on}
              className={chip(on)}
              onClick={() => onChange(on ? value.filter((picked) => picked !== color) : [...value, color])}
            >
              <span className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} aria-hidden />
              {COLOR_LABELS[color]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

type SearchFiltersProps = {
  /** Called with the search terms for the picked filters, e.g. ["c:r", "mv<=2"]. */
  onApply: (terms: string[]) => void;
};

/** Pick filters and add them to the search as typed terms. */
export default function SearchFilters({ onApply }: SearchFiltersProps) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const update = (changes: Partial<Filters>) => setFilters((current) => ({ ...current, ...changes }));
  const terms = filterTerms(filters);

  return (
    <form
      aria-label="Search filters"
      className="grid gap-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5 dark:border-gray-800 dark:bg-gray-950/60 dark:shadow-none"
      onSubmit={(e) => {
        e.preventDefault();
        if (terms.length === 0) return;
        onApply(terms);
        setFilters(EMPTY_FILTERS);
      }}
    >
      <div className="flex flex-col gap-2">
        <ColorPicker legend="Colors" value={filters.colors} onChange={(colors) => update({ colors })} />
        <select
          aria-label="How to match colors"
          className={`${selectInput} self-start`}
          value={filters.colorMode}
          onChange={(e) => update({ colorMode: e.target.value as ColorMode })}
        >
          {(Object.keys(COLOR_MODE_LABELS) as ColorMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {COLOR_MODE_LABELS[mode]}
            </option>
          ))}
        </select>
      </div>

      <ColorPicker
        legend="Color identity (within)"
        value={filters.identity}
        onChange={(identity) => update({ identity })}
      />

      <fieldset className="sm:col-span-2">
        <legend className={legendClass}>Rarity</legend>
        <div className="flex flex-wrap gap-2">
          {RARITY_ORDER.map((rarity) => {
            const on = filters.rarity === rarity;
            return (
              <button
                key={rarity}
                type="button"
                aria-pressed={on}
                className={chip(on)}
                onClick={() => update({ rarity: on ? "" : rarity })}
              >
                {capitalize(rarity)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className={legendClass}>Type</span>
        <input
          type="text"
          className={textInput}
          placeholder="creature, goblin, legendary..."
          {...searchInputProps}
          value={filters.type}
          onChange={(e) => update({ type: e.target.value })}
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className={legendClass}>Set code</span>
        <input
          type="text"
          className={textInput}
          placeholder="e.g. lea, dmu"
          {...searchInputProps}
          value={filters.set}
          onChange={(e) => update({ set: e.target.value })}
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className={legendClass}>Legal in format</span>
        <select
          className={`${selectInput} self-start`}
          value={filters.format}
          onChange={(e) => update({ format: e.target.value as Filters["format"] })}
        >
          <option value="">Any format</option>
          {FORMATS.map((format) => (
            <option key={format} value={format}>
              {capitalize(format)}
            </option>
          ))}
        </select>
      </label>

      <fieldset>
        <legend className={legendClass}>Mana value</legend>
        <div className="flex items-center gap-2">
          <span className="block w-24">
            <input
              type="number"
              min={0}
              aria-label="Lowest mana value"
              placeholder="min"
              className={textInput}
              value={filters.mvMin}
              onChange={(e) => update({ mvMin: e.target.value })}
            />
          </span>
          <span className={mutedText}>to</span>
          <span className="block w-24">
            <input
              type="number"
              min={0}
              aria-label="Highest mana value"
              placeholder="max"
              className={textInput}
              value={filters.mvMax}
              onChange={(e) => update({ mvMax: e.target.value })}
            />
          </span>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" className={`${primaryAction} disabled:opacity-50`} disabled={terms.length === 0}>
          Add to search
        </button>
        <button type="button" className={secondaryAction} onClick={() => setFilters(EMPTY_FILTERS)}>
          Clear filters
        </button>
        {terms.length > 0 && (
          <code className="rounded-lg bg-gray-100 px-2 py-1 text-sm text-gray-800 dark:bg-gray-900 dark:text-gray-200">
            {terms.join(" ")}
          </code>
        )}
      </div>
    </form>
  );
}
