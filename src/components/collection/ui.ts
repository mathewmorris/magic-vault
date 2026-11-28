import { type ColorFilter } from "~/utils/collectionView";

/** Small rounded toggle, like a filter chip. Pass whether it's on. */
export function chip(on: boolean): string {
  return [
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition",
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300",
    on
      ? "border-pink-500 bg-pink-50 text-pink-700 dark:bg-pink-950/60 dark:text-pink-200"
      : "border-gray-300 text-gray-700 hover:border-pink-400 dark:border-gray-700 dark:text-gray-300 dark:hover:border-pink-500",
  ].join(" ");
}

/** A round button holding one symbol, like + or -. */
export const iconButton =
  "inline-flex h-8 w-8 items-center justify-center rounded-full border border-gray-300 text-lg font-semibold leading-none transition hover:border-pink-500 hover:text-pink-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-40 dark:border-gray-600 dark:hover:text-pink-300";

export const textInput =
  "w-full rounded-full border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900 placeholder:text-gray-500 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-300 dark:border-gray-700 dark:bg-gray-950 dark:text-white dark:placeholder:text-gray-500";

export const selectInput =
  "rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-300 dark:border-gray-700 dark:bg-gray-950 dark:text-white";

/** Background color for each color filter, in Magic's own colors. */
export const COLOR_SWATCH: Record<ColorFilter, string> = {
  W: "bg-[#f4efd2]",
  U: "bg-[#1f6fb5]",
  B: "bg-[#3a3330]",
  R: "bg-[#d3352c]",
  G: "bg-[#1d7a45]",
  C: "bg-[#b9b2ab]",
  M: "bg-[#d4a72c]",
};

/** Text color for a set badge, by rarity, the way the set symbol is colored. */
export const RARITY_TEXT: Record<string, string> = {
  common: "text-gray-700 dark:text-gray-300",
  uncommon: "text-slate-500 dark:text-slate-300",
  rare: "text-amber-600 dark:text-amber-400",
  mythic: "text-orange-600 dark:text-orange-400",
  special: "text-purple-500 dark:text-purple-200",
  bonus: "text-purple-500 dark:text-purple-200",
};

export const RARITY_DOT: Record<string, string> = {
  common: "bg-gray-800 dark:bg-gray-300",
  uncommon: "bg-slate-400",
  rare: "bg-amber-500",
  mythic: "bg-orange-600",
  special: "bg-purple-400",
  bonus: "bg-purple-400",
};
