import { PRODUCTION_HOSTS } from "~/server/previewLogin/enabled";
import { usesEdhrecStandIn } from "./standIn";

const PREVIEW_HOST = "magic-vault-abc123-magicians.vercel.app";

describe("usesEdhrecStandIn", () => {
  test("a preview gets the made-up picks", () => {
    expect(usesEdhrecStandIn(PREVIEW_HOST, { VERCEL_ENV: "preview" })).toBe(true);
    expect(usesEdhrecStandIn(null, { VERCEL_ENV: "preview" })).toBe(true);
  });

  test.each(PRODUCTION_HOSTS)("%s never does, whatever the settings say", (host) => {
    for (const VERCEL_ENV of ["production", "preview", "development", "", undefined]) {
      expect(usesEdhrecStandIn(host, { VERCEL: "1", VERCEL_ENV, PREVIEW_LOGIN: "on", PREVIEW_GATE: "on" })).toBe(false);
      expect(usesEdhrecStandIn(`${host}:443`, { VERCEL_ENV })).toBe(false);
    }
  });

  test.each(["production", "Preview", "development", "", undefined])("VERCEL_ENV=%s asks the real site on any host", (value) => {
    for (const host of [PREVIEW_HOST, "localhost:3000", null]) {
      expect(usesEdhrecStandIn(host, { VERCEL_ENV: value, PREVIEW_LOGIN: "on", PREVIEW_GATE: "on" })).toBe(false);
    }
  });
});
