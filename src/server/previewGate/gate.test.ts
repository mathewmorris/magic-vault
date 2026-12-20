import {
  closedDoorHtml,
  isAutomation,
  isOpenPath,
  isPreviewGateOn,
  issuerOrigin,
  parseAllowlist,
  passFor,
  passOwner,
} from "./gate";

const SECRET = "preview-secret";
const list = parseAllowlist("Mat@Example.com, reid@example.com");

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
  test("lets Vercel's own paths and the sign-in hand-off through", () => {
    for (const path of ["/.well-known/vercel-user-meta", "/_vercel/insights/view", "/api/preview-pass", "/api/preview-pass/callback", "/api/preview-pass/verify"]) {
      expect(isOpenPath(path)).toBe(true);
    }
  });

  test("never matches the app's pages or API", () => {
    for (const path of ["/", "/preview-login", "/api/preview-login", "/api/preview-passx", "/api/trpc/x", "/_next/static/a.js", "/_vercelx", "/api/preview-pass/callbackx"]) {
      expect(isOpenPath(path)).toBe(false);
    }
  });
});

describe("parseAllowlist", () => {
  test("reads emails, lowercased", () => {
    expect([...list]).toEqual(["mat@example.com", "reid@example.com"]);
  });

  test("skips junk and is empty when unset", () => {
    expect([...parseAllowlist("nope, a@b, ,x@y.z")]).toEqual(["x@y.z"]);
    expect(parseAllowlist(undefined).size).toBe(0);
  });
});

describe("issuerOrigin", () => {
  test("defaults to production and drops a trailing slash", () => {
    expect(issuerOrigin({})).toBe("https://magic-vault.mathewmorris.com");
    expect(issuerOrigin({ PREVIEW_PASS_ISSUER: "http://localhost:3000/" })).toBe("http://localhost:3000");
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
  test("a pass for a listed person checks out", async () => {
    const pass = await passFor("reid@example.com", SECRET);
    expect(await passOwner(pass, SECRET, list)).toBe("reid@example.com");
  });

  test("forged, expired, wrong-secret and off-list passes fail", async () => {
    const pass = await passFor("reid@example.com", SECRET);
    expect(await passOwner(undefined, SECRET, list)).toBeNull();
    expect(await passOwner(pass, undefined, list)).toBeNull();
    expect(await passOwner(pass, "other-secret", list)).toBeNull();
    expect(await passOwner(`${pass}x`, SECRET, list)).toBeNull();
    const [, exp, sig] = pass.split(".");
    const mat = btoa("mat@example.com").replace(/=+$/, "");
    expect(await passOwner(`${mat}.${exp}.${sig}`, SECRET, list)).toBeNull();
    expect(await passOwner(pass, SECRET, list, Date.now() + 31 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(await passOwner(pass, SECRET, parseAllowlist("mat@example.com"))).toBeNull();
  });
});

describe("closedDoorHtml", () => {
  test("has a Sign in link and escapes what it shows", () => {
    const html = closedDoorHtml('https://x.test/?to="<b>"', "not-listed", "<b>@x.y");
    expect(html).toContain("Sign in");
    expect(html).not.toContain("<b>");
    expect(html).toContain("Ask Mat to add you");
  });
});
