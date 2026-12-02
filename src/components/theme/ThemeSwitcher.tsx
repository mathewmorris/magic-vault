"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { THEMES, themeCookie, type ThemeId } from "~/utils/theme/themes";

// Each look's two signature colors, fixed so a swatch shows its own look
// whatever look is on now.
const SWATCH: Record<ThemeId, [string, string]> = {
  "neon-bar": ["#ff2bb3", "#2dd0e6"],
  "pixel-terminal": ["#2fd977", "#0a1411"],
  "after-hours": ["#e69f3c", "#e05479"],
};

/**
 * Always in the nav: three swatches, one per look. A click switches the look
 * right away (one attribute on <html>) and keeps the pick in a cookie so the
 * next page load starts in it.
 */
export default function ThemeSwitcher({ initial }: { initial: ThemeId }) {
  const [current, setCurrent] = useState<ThemeId>(initial);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  function pick(theme: ThemeId) {
    document.documentElement.dataset.theme = theme;
    document.cookie = themeCookie(theme);
    setCurrent(theme);
  }

  // Arrow keys move between looks, like any radio group.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = THEMES.findIndex((theme) => theme.id === current);
    const next = (index + step + THEMES.length) % THEMES.length;
    const theme = THEMES[next];
    if (!theme) return;
    pick(theme.id);
    buttons.current[next]?.focus();
  }

  const active = THEMES.find((theme) => theme.id === current) ?? THEMES[0];

  return (
    <div className="flex items-center gap-2">
      <div
        role="radiogroup"
        aria-label="Look"
        onKeyDown={onKeyDown}
        className="flex items-center gap-1 rounded-full border border-gray-700 bg-gray-950/60 p-1"
      >
        {THEMES.map((theme, index) => {
          const selected = theme.id === current;
          const [a, b] = SWATCH[theme.id];
          return (
            <button
              key={theme.id}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${theme.name} look`}
              title={`${theme.name}: ${theme.blurb}`}
              tabIndex={selected ? 0 : -1}
              data-theme-option={theme.id}
              onClick={() => pick(theme.id)}
              className={`grid h-7 w-7 place-items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400 ${
                selected ? "bg-gray-700" : "hover:bg-gray-800"
              }`}
            >
              <span
                aria-hidden="true"
                className={`block h-4 w-4 rounded-full ${selected ? "ring-2 ring-white/80" : "opacity-80"}`}
                style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }}
              />
            </button>
          );
        })}
      </div>
      <span className="hidden text-xs font-semibold text-gray-300 lg:inline" aria-live="polite">
        {active.name}
      </span>
    </div>
  );
}
