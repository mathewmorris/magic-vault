/**
 * The Late Shift legacy preset has to reach Tailwind, or the looks quietly
 * fall back to stock gray, pink and purple and light mode keeps dark
 * backgrounds. Load tailwind.config.ts the way the build does (jiti, the
 * loader Tailwind uses for a .ts config) and check what it resolves to.
 */
import path from "node:path";

type Colors = Record<string, Record<string, unknown>>;

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
function loadLikeTheBuild(): { raw: Record<string, unknown>; colors: Colors } {
  const jiti = require("jiti")(__filename, { interopDefault: true });
  const loaded = jiti(path.join(process.cwd(), "tailwind.config.ts"));
  const raw = (loaded.default ?? loaded) as Record<string, unknown>;
  const resolveConfig = require("tailwindcss/resolveConfig");
  const resolved = (resolveConfig.default ?? resolveConfig)(raw);
  return { raw, colors: resolved.theme.colors as Colors };
}
/* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */

describe("Tailwind config with the looks on", () => {
  const saved = process.env.NEXT_PUBLIC_FEATURE_THEMES;
  beforeAll(() => {
    process.env.NEXT_PUBLIC_FEATURE_THEMES = "on";
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_FEATURE_THEMES;
    else process.env.NEXT_PUBLIC_FEATURE_THEMES = saved;
  });

  it("points gray, pink and purple at the active look", () => {
    const { raw, colors } = loadLikeTheBuild();
    const presets = (raw.presets ?? []) as Record<string, unknown>[];
    const shape = {
      configKeys: Object.keys(raw),
      presetKeys: presets.map((preset) => Object.keys(preset ?? {})),
      gray900: colors.gray?.["900"],
    };
    expect(shape.presetKeys).toEqual([["theme"]]);
    expect(String(colors.gray?.["900"])).toContain("--ls-legacy-gray-900-rgb");
    expect(String(colors.pink?.["500"])).toContain("--ls-legacy-pink-500-rgb");
    expect(String(colors.purple?.["500"])).toContain("--ls-legacy-purple-500-rgb");
  });
});
