import { describe, expect, it } from "@jest/globals";

import {
  DEFAULT_THEME,
  THEMES,
  isThemeId,
  modeCookie,
  modeFromCookie,
  themeCookie,
  themeFromCookie,
} from "./themes";

describe("themes", () => {
  it("has the three Late Shift themes, Open Late first as the default", () => {
    expect(THEMES.map((theme) => theme.id)).toEqual(["open-late", "phosphor", "lamplight"]);
    expect(DEFAULT_THEME).toBe("open-late");
  });

  it.each(["open-late", "phosphor", "lamplight"])("keeps a saved %p", (id) => {
    expect(isThemeId(id)).toBe(true);
    expect(themeFromCookie(id)).toBe(id);
  });

  it.each([
    ["neon-bar", "open-late"],
    ["pixel-terminal", "phosphor"],
    ["after-hours", "lamplight"],
  ])("moves an old %p cookie to %p", (old, id) => {
    expect(themeFromCookie(old)).toBe(id);
  });

  it.each([undefined, null, "", "classic", "OPEN-LATE", "phosphor; Path=/", "toString"])(
    "falls back to the default for %p",
    (value) => {
      expect(themeFromCookie(value)).toBe(DEFAULT_THEME);
    },
  );

  it("reads a saved mode and follows the device otherwise", () => {
    expect(modeFromCookie("light")).toBe("light");
    expect(modeFromCookie("dark")).toBe("dark");
    expect(modeFromCookie(undefined)).toBeNull();
    expect(modeFromCookie("system")).toBeNull();
  });

  it("writes cookies that last a year on every page", () => {
    expect(themeCookie("lamplight")).toBe("mv-theme=lamplight; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(modeCookie("light")).toBe("mv-mode=light; Path=/; Max-Age=31536000; SameSite=Lax");
  });
});
