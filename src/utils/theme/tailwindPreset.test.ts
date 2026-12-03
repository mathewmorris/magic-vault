/**
 * The Late Shift legacy preset has to reach Tailwind, or the looks quietly
 * fall back to stock gray, pink and purple and light mode keeps dark
 * backgrounds. Load tailwind.config.ts the way the build does (plain Node,
 * with jiti, the loader Tailwind uses for a .ts config) in a child process
 * with the looks flag on, and check what it resolves to.
 */
import { execFileSync } from "node:child_process";

const SCRIPT = `
const path = require("node:path");
const jiti = require("jiti")(path.join(process.cwd(), "tailwind.config.ts"), { interopDefault: true });
const loaded = jiti(path.join(process.cwd(), "tailwind.config.ts"));
const config = loaded.default ?? loaded;
const resolveConfig = require("tailwindcss/resolveConfig");
const colors = (resolveConfig.default ?? resolveConfig)(config).theme.colors;
process.stdout.write(JSON.stringify({
  presetKeys: (config.presets ?? []).map((preset) => Object.keys(preset ?? {})),
  gray900: String(colors.gray["900"]),
  pink500: String(colors.pink["500"]),
  purple500: String(colors.purple["500"]),
}));
`;

function resolveWithLooksOn(): Record<string, unknown> {
  const out = execFileSync(process.execPath, ["-e", SCRIPT], {
    cwd: process.cwd(),
    env: { ...process.env, NEXT_PUBLIC_FEATURE_THEMES: "on" },
    encoding: "utf8",
  });
  return JSON.parse(out) as Record<string, unknown>;
}

describe("Tailwind config with the looks on", () => {
  it("points gray, pink and purple at the active look", () => {
    const got = resolveWithLooksOn();
    expect(got).toEqual({
      presetKeys: [["theme"]],
      gray900: expect.stringContaining("--ls-legacy-gray-900-rgb") as unknown,
      pink500: expect.stringContaining("--ls-legacy-pink-500-rgb") as unknown,
      purple500: expect.stringContaining("--ls-legacy-purple-500-rgb") as unknown,
    });
  });
});
