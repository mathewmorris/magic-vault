import { describe, expect, it } from "@jest/globals";

import { DEFAULT_THEME, THEMES, isThemeId, themeCookie, themeFromCookie } from "./themes";

describe("themes", () => {
  it("has the three looks, Neon Bar first as the default", () => {
    expect(THEMES.map((theme) => theme.id)).toEqual(["neon-bar", "pixel-terminal", "after-hours"]);
    expect(DEFAULT_THEME).toBe("neon-bar");
  });

  it.each(["neon-bar", "pixel-terminal", "after-hours"])("keeps a saved %p", (id) => {
    expect(isThemeId(id)).toBe(true);
    expect(themeFromCookie(id)).toBe(id);
  });

  it.each([undefined, null, "", "classic", "NEON-BAR", "neon-bar; Path=/"])("falls back to the default for %p", (value) => {
    expect(themeFromCookie(value)).toBe(DEFAULT_THEME);
  });

  it("writes a cookie that lasts a year on every page", () => {
    expect(themeCookie("after-hours")).toBe("mv-theme=after-hours; Path=/; Max-Age=31536000; SameSite=Lax");
  });
});
