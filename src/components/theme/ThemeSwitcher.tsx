"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { THEMES, modeCookie, themeCookie, type Mode, type ThemeId } from "~/utils/theme/themes";

// Each look's two signature colors, fixed so a swatch shows its own look
// whatever look is on now.
const SWATCH: Record<ThemeId, [string, string]> = {
  "open-late": ["#ff2bb3", "#2dd0e6"],
  phosphor: ["#2fd977", "#0a1411"],
  lamplight: ["#e69f3c", "#e05479"],
};

/**
 * Always in the nav: three swatches, one per look, and a dark/light button.
 * A click switches right away (one attribute on <html>) and keeps the pick in
 * a cookie so the next page load starts in it.
 */
export default function ThemeSwitcher({
  initial,
  initialMode,
}: {
  initial: ThemeId;
  /** null: no pick yet, so the page follows the device (set before paint). */
  initialMode: Mode | null;
}) {
  const [current, setCurrent] = useState<ThemeId>(initial);
  const [mode, setMode] = useState<Mode>(initialMode ?? "dark");
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  // With no saved pick, the boot script chose from the device's setting.
  useEffect(() => {
    if (initialMode) return;
    setMode(document.documentElement.dataset.mode === "light" ? "light" : "dark");
  }, [initialMode]);

  function flipMode() {
    const next: Mode = mode === "dark" ? "light" : "dark";
    document.documentElement.dataset.mode = next;
    document.cookie = modeCookie(next);
    setMode(next);
  }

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
                className={`block h-4 w-4 rounded-full ${selected ? "ring-2 ring-gray-100/80" : "opacity-80"}`}
                style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }}
              />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={flipMode}
        aria-pressed={mode === "light"}
        aria-label="Light mode"
        title={mode === "light" ? "Switch to dark" : "Switch to light"}
        data-mode-toggle
        className="grid h-9 w-9 place-items-center rounded-full border border-gray-700 bg-gray-950/60 text-gray-200 transition hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-400"
      >
        {mode === "light" ? <SunIcon /> : <MoonIcon />}
      </button>
      <span className="hidden text-xs font-semibold text-gray-300 lg:inline" aria-live="polite">
        {active.name}
      </span>
    </div>
  );
}

function SunIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}
