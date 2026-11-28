"use client";

import Image from "next/image";
import Link from "next/link";
import { type ReactNode } from "react";

import { COLOR_SWATCH } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { FORMAT_LABELS, isDeckFormat } from "~/utils/deck/checkDeck";
import { formatUsd } from "~/utils/price";

const COLOR_ORDER = ["W", "U", "B", "R", "G"] as const;
const COLOR_NAMES: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };

export function deckFormatLabel(format: string): string {
  return isDeckFormat(format) ? FORMAT_LABELS[format] : format;
}

/** Small dots in Magic's colors. Colorless decks show nothing. */
export function ColorPips({ colors }: { colors: string[] }) {
  const shown = COLOR_ORDER.filter((color) => colors.includes(color));
  if (shown.length === 0) return null;
  return (
    <span className="inline-flex gap-1" role="img" aria-label={`Colors: ${shown.map((c) => COLOR_NAMES[c]).join(", ")}`}>
      {shown.map((color) => (
        <span key={color} className={`h-3 w-3 rounded-full ring-1 ring-black/10 dark:ring-white/20 ${COLOR_SWATCH[color]}`} />
      ))}
    </span>
  );
}

export function FormatBadge({ format }: { format: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-900/60 dark:text-purple-200">
      {deckFormatLabel(format)}
    </span>
  );
}

/** Green "Legal", or amber "N problems". */
export function LegalityChip({ problemCount }: { problemCount: number }) {
  const legal = problemCount === 0;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
        legal
          ? "bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200"
          : "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
      }`}
    >
      {legal ? "Legal" : `${problemCount} ${problemCount === 1 ? "problem" : "problems"}`}
    </span>
  );
}

export type DeckTileCover = { art: string; name: string; artist: string | null };

/** "Atraxa, Praetors' Voice · Illus. Victor Adame Minguez · © Wizards of the Coast" */
export function artCredit(cover: DeckTileCover): string {
  return `${cover.name} · ${cover.artist ? `Illus. ${cover.artist} · ` : ""}© Wizards of the Coast`;
}

/** The art band at the top of a deck tile, or a soft gradient when there's no art yet. */
export function DeckArt({ cover, hoverZoom = true }: { cover: DeckTileCover | null | undefined; hoverZoom?: boolean }) {
  return (
    <span className="relative block aspect-[16/9] overflow-hidden bg-gradient-to-br from-purple-200 via-pink-100 to-amber-50 dark:from-purple-950 dark:via-gray-900 dark:to-pink-950">
      {cover ? (
        <Image
          src={cover.art}
          alt=""
          fill
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          className={`object-cover ${hoverZoom ? "transition duration-300 group-hover:scale-105" : ""}`}
          unoptimized
        />
      ) : (
        <span className="flex h-full items-center justify-center text-4xl opacity-40" aria-hidden>
          ✦
        </span>
      )}
    </span>
  );
}

export type DeckTileSummary = {
  cardCount: number;
  totalCents: number;
  colors: string[];
  cover: DeckTileCover | null;
  problemCount: number;
  owned: number;
  needed: number;
};

type DeckTileProps = {
  deck: { id: string; name: string; format: string; cardCount: number };
  /** Undefined while the numbers are still loading. */
  summary: DeckTileSummary | undefined;
  loading?: boolean;
  onPrefetch?: () => void;
};

/** One deck on the decks list: art, name, format, count, value, colors, legality and ownership. */
export function DeckTile({ deck, summary, loading = false, onPrefetch }: DeckTileProps) {
  const count = summary?.cardCount ?? deck.cardCount;
  return (
    <li>
      <Link
        href={`/deck/${deck.id}`}
        onPointerEnter={onPrefetch}
        onFocus={onPrefetch}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-gray-800 dark:bg-gray-950 dark:hover:border-purple-700"
      >
        <DeckArt cover={summary?.cover} />
        <span className="flex flex-1 flex-col gap-2 p-4">
          <span className="flex items-start justify-between gap-2">
            <span className="text-lg font-semibold leading-tight group-hover:text-pink-600 dark:group-hover:text-pink-300">
              {deck.name}
            </span>
            <FormatBadge format={deck.format} />
          </span>
          <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${mutedText}`}>
            <span>
              {count.toLocaleString("en-US")} {count === 1 ? "card" : "cards"}
            </span>
            {summary && count > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="font-semibold text-gray-900 dark:text-white">{formatUsd(summary.totalCents)}</span>
              </>
            )}
            {summary && <ColorPips colors={summary.colors} />}
          </span>
          {loading && !summary ? (
            <span className={`text-xs ${mutedText}`}>Checking the deck...</span>
          ) : summary && count > 0 ? (
            <span className="flex flex-wrap items-center gap-2">
              <LegalityChip problemCount={summary.problemCount} />
              <span className={`text-xs ${mutedText}`}>
                Own {summary.owned.toLocaleString("en-US")} of {summary.needed.toLocaleString("en-US")}
              </span>
            </span>
          ) : count === 0 ? (
            <span className={`text-xs ${mutedText}`}>Empty. Time to add some cards.</span>
          ) : null}
          {summary?.cover && <span className="mt-auto pt-1 text-[10px] text-gray-600 dark:text-gray-400">{artCredit(summary.cover)}</span>}
        </span>
      </Link>
    </li>
  );
}

/** The dashed "+ New deck" tile at the end of the grid. */
export function NewDeckTile({ href = "/deck/create", children = "New deck" }: { href?: string; children?: ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 p-6 text-center font-semibold text-gray-600 transition hover:border-pink-500 hover:text-pink-600 dark:border-gray-700 dark:text-gray-400 dark:hover:text-pink-300"
      >
        <span className="text-3xl leading-none" aria-hidden>
          +
        </span>
        {children}
      </Link>
    </li>
  );
}
