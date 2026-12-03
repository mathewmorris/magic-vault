/**
 * The app's themes: Late Shift, from the @mathewmorris/late-shift token
 * package. Each is a set of CSS variables under [data-theme="<id>"] on
 * <html>, in a dark and a light mode ([data-mode]), so switching is one
 * attribute, no reload. Picks are kept in cookies so the server renders the
 * right one first (no flash of the wrong theme).
 */
export const THEMES = [
  { id: "open-late", name: "Open Late", blurb: "9 PM, neon signs, everybody's in" },
  { id: "phosphor", name: "Phosphor", blurb: "2 AM, green screen, square corners" },
  { id: "lamplight", name: "Lamplight", blurb: "5 AM, warm lamps, quiet rain" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "open-late";

export const MODES = ["dark", "light"] as const;

export type Mode = (typeof MODES)[number];

export const THEME_COOKIE = "mv-theme";
export const MODE_COOKIE = "mv-mode";

/** A year, so the pick sticks around. */
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

// The working names the themes had before the package; old cookies still work.
const RENAMED = new Map<string, ThemeId>([
  ["neon-bar", "open-late"],
  ["pixel-terminal", "phosphor"],
  ["after-hours", "lamplight"],
]);

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEMES.some((theme) => theme.id === value);
}

/** The cookie's value as a theme, or the default when it's missing or junk. */
export function themeFromCookie(value: string | undefined | null): ThemeId {
  if (isThemeId(value)) return value;
  if (!value) return DEFAULT_THEME;
  return RENAMED.get(value) ?? DEFAULT_THEME;
}

/** The cookie's mode, or null to follow the device's setting. */
export function modeFromCookie(value: string | undefined | null): Mode | null {
  return value === "dark" || value === "light" ? value : null;
}

export function themeCookie(theme: ThemeId): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
}

export function modeCookie(mode: Mode): string {
  return `${MODE_COOKIE}=${mode}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
}

/**
 * Runs in <head> before the page paints when there's no mode cookie: sets
 * data-mode from the device's setting, so the app's CSS only has to handle
 * data-mode="dark" and data-mode="light".
 */
export const MODE_BOOT_SCRIPT =
  "(function(){var d=document.documentElement;if(d.dataset.theme&&!d.dataset.mode){d.dataset.mode=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}})();";
