import {
  areCodesSetUp,
  closedDoorHtml,
  codeOwner,
  isAutomation,
  isOpenPath,
  isPreviewGateOn,
  normalizeCode,
  parsePasscodes,
  passFor,
  passOwner,
} from "./gate";

const SECRET = "preview-secret";
const codes = parsePasscodes("Mat=Blue Moose Pancakes, reid=tidal moss ember crane");
const names = new Set(codes.keys());

describe("isPreviewGateOn", () => {
  test("is on for every Vercel preview deploy", () => {
    expect(isPreviewGateOn({ VERCEL: "1", VERCEL_ENV: "preview" })).toBe(true);
  });

  test("is off for production, local dev and CI's fake previews", () => {
    expect(isPreviewGateOn({ VERCEL: "1", VERCEL_ENV: "production" })).toBe(false);
    expect(isPreviewGateOn({ VERCEL_ENV: "preview", PREVIEW_LOGIN: "on" })).toBe(false);
    expect(isPreviewGateOn({})).toBe(false);
  });

  test("PREVIEW_GATE=on turns it on for the gate's own tests", () => {
    expect(isPreviewGateOn({ PREVIEW_GATE: "on" })).toBe(true);
  });
});

describe("isOpenPath", () => {
  test("lets Vercel's own paths, the door and the logo through", () => {
    for (const path of ["/.well-known/vercel-user-meta", "/_vercel/insights/view", "/api/preview-pass", "/magicvault-logo.png"]) {
      expect(isOpenPath(path)).toBe(true);
    }
  });

  test("never matches the app's pages or API", () => {
    for (const path of ["/", "/preview-login", "/api/preview-login", "/api/preview-passx", "/api/preview-pass/x", "/api/trpc/x", "/_next/static/a.js", "/_next/image", "/_vercelx", "/x/magicvault-logo.png"]) {
      expect(isOpenPath(path)).toBe(false);
    }
  });
});

describe("parsePasscodes", () => {
  test("reads name=code pairs, names and codes lowercased", () => {
    expect([...codes]).toEqual([
      ["mat", "blue moose pancakes"],
      ["reid", "tidal moss ember crane"],
    ]);
  });

  test("drops short codes, bad names and junk, and is empty when unset", () => {
    expect([...parsePasscodes("a=short,=no name here at all,bad name=long enough code,ok=long enough code")]).toEqual([
      ["ok", "long enough code"],
    ]);
    expect(parsePasscodes(undefined).size).toBe(0);
  });
});

describe("codeOwner", () => {
  test("finds whose code it is, forgiving caps and extra spaces from a phone", () => {
    expect(codeOwner("Tidal  Moss Ember Crane ", codes)).toBe("reid");
    expect(codeOwner("blue moose pancakes", codes)).toBe("mat");
  });

  test("a wrong, partial or empty code is nobody's", () => {
    expect(codeOwner("blue moose", codes)).toBeNull();
    expect(codeOwner("blue moose pancakess", codes)).toBeNull();
    expect(codeOwner("", codes)).toBeNull();
    expect(codeOwner(null, codes)).toBeNull();
    expect(codeOwner("anything at all here", new Map())).toBeNull();
  });

  test("normalizeCode trims, lowercases and squeezes spaces", () => {
    expect(normalizeCode("  A\tB  c ")).toBe("a b c");
  });
});

describe("isAutomation", () => {
  const key = "k".repeat(32);
  test("matches only the full key", () => {
    expect(isAutomation(key, { PREVIEW_AUTOMATION_KEY: key })).toBe(true);
    expect(isAutomation(key.slice(1), { PREVIEW_AUTOMATION_KEY: key })).toBe(false);
    expect(isAutomation(null, { PREVIEW_AUTOMATION_KEY: key })).toBe(false);
  });

  test("a short or missing key opens nothing", () => {
    expect(isAutomation("short", { PREVIEW_AUTOMATION_KEY: "short" })).toBe(false);
    expect(isAutomation("", {})).toBe(false);
  });
});

describe("passes", () => {
  test("a pass for someone with a code checks out", async () => {
    const pass = await passFor("reid", SECRET);
    expect(await passOwner(pass, SECRET, names)).toBe("reid");
  });

  test("forged, expired, wrong-secret and removed passes fail", async () => {
    const pass = await passFor("reid", SECRET);
    expect(await passOwner(undefined, SECRET, names)).toBeNull();
    expect(await passOwner(pass, undefined, names)).toBeNull();
    expect(await passOwner(pass, "other-secret", names)).toBeNull();
    expect(await passOwner(`${pass}x`, SECRET, names)).toBeNull();
    const [, exp, sig] = pass.split(".");
    const mat = btoa("mat").replace(/=+$/, "");
    expect(await passOwner(`${mat}.${exp}.${sig}`, SECRET, names)).toBeNull();
    expect(await passOwner(pass, SECRET, names, Date.now() + 31 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(await passOwner(pass, SECRET, new Set(["mat"]))).toBeNull();
  });
});

describe("closedDoorHtml", () => {
  const env = { PREVIEW_PASSCODES: "mat=blue moose pancakes", NEXTAUTH_SECRET: SECRET };

  test("is a code box that posts to the door, with no link out", () => {
    const html = closedDoorHtml({ env });
    expect(html).toContain('action="/api/preview-pass"');
    expect(html).toContain('name="code"');
    expect(html).not.toContain("http");
    expect(html).not.toContain('class="note"');
  });

  test("says so after a wrong code", () => {
    const html = closedDoorHtml({ wrongCode: true, env });
    expect(html).toContain("That code didn't work");
    expect(html).not.toContain("No preview codes are set up");
  });

  test("says so when no code could work, without giving any away", () => {
    for (const shut of [{}, { ...env, PREVIEW_PASSCODES: "mat=short" }, { ...env, NEXTAUTH_SECRET: undefined }]) {
      expect(areCodesSetUp(shut)).toBe(false);
      const html = closedDoorHtml({ wrongCode: true, env: shut });
      expect(html).toContain("No preview codes are set up on this build yet");
      expect(html).toContain("That code didn't work");
      expect(html).not.toContain("moose");
    }
    expect(areCodesSetUp(env)).toBe(true);
  });
});
