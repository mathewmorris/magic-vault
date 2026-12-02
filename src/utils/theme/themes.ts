/**
 * The app's looks. Each one is a set of CSS variables in globals.css under
 * [data-theme="<id>"] on <html>, so switching is one attribute, no reload.
 * The pick is kept in a cookie so the server renders the right look first
 * (no flash of the wrong one).
 */
export const THEMES = [
  { id: "neon-bar", name: "Neon Bar", blurb: "Neon signs, late night" },
  { id: "pixel-terminal", name: "Pixel Terminal", blurb: "Green screen, square corners" },
  { id: "after-hours", name: "After Hours", blurb: "Warm lamps, quiet rain" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "neon-bar";

export const THEME_COOKIE = "mv-theme";

/** A year, so the pick sticks around. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEMES.some((theme) => theme.id === value);
}

/** The cookie's value as a theme, or the default when it's missing or junk. */
export function themeFromCookie(value: string | undefined | null): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME;
}

export function themeCookie(theme: ThemeId): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
}
