import {
  MIN_KEY_LENGTH,
  closedDoorHtml,
  isPreviewGateOn,
  isVercelSystemPath,
  keyOwner,
  parseAccessKeys,
  passFor,
  passOwner,
} from "./gate";

const MAT = "mat-key-0123456789abcdefghij";
const REID = "reid-key-0123456789abcdefghij";
const keys = parseAccessKeys(`mat=${MAT}, reid=${REID}`);

describe("isPreviewGateOn", () => {
  test("is on for every Vercel preview deploy", () => {
    expect(isPreviewGateOn({ VERCEL: "1", VERCEL_ENV: "preview" })).toBe(true);
    expect(isPreviewGateOn({ VERCEL: "1", VERCEL_ENV: "preview", PREVIEW_LOGIN: "on" })).toBe(true);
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

describe("parseAccessKeys", () => {
  test("reads name=key pairs", () => {
    expect([...keys.entries()]).toEqual([
      ["mat", MAT],
      ["reid", REID],
    ]);
  });

  test("skips short keys, bad names and junk", () => {
    const parsed = parseAccessKeys(`ci=short,=${MAT},bad name=${MAT},junk,ok=${"x".repeat(MIN_KEY_LENGTH)}`);
    expect([...parsed.keys()]).toEqual(["ok"]);
  });

  test("is empty when unset, so nobody gets in", () => {
    expect(parseAccessKeys(undefined).size).toBe(0);
    expect(keyOwner(MAT, parseAccessKeys(undefined))).toBeNull();
  });
});

describe("keyOwner", () => {
  test("names whose key it is", () => {
    expect(keyOwner(MAT, keys)).toBe("mat");
    expect(keyOwner(REID, keys)).toBe("reid");
  });

  test("refuses anything else", () => {
    expect(keyOwner(null, keys)).toBeNull();
    expect(keyOwner("", keys)).toBeNull();
    expect(keyOwner(MAT.slice(0, -1), keys)).toBeNull();
    expect(keyOwner(`${MAT}x`, keys)).toBeNull();
    expect(keyOwner(MAT.toUpperCase(), keys)).toBeNull();
  });
});

describe("passes", () => {
  test("a pass made for someone checks out as theirs", async () => {
    const pass = await passFor("reid", keys);
    expect(pass).toMatch(/^reid\./);
    expect(await passOwner(pass!, keys)).toBe("reid");
  });

  test("no pass for people not on the list", async () => {
    expect(await passFor("stranger", keys)).toBeNull();
  });

  test("forged, swapped and stale passes fail", async () => {
    const reidPass = (await passFor("reid", keys))!;
    expect(await passOwner(undefined, keys)).toBeNull();
    expect(await passOwner("reid", keys)).toBeNull();
    expect(await passOwner(`reid.${"A".repeat(43)}`, keys)).toBeNull();
    expect(await passOwner(reidPass.replace(/^reid/, "mat"), keys)).toBeNull();
    // Reid taken off the list: his old pass stops working.
    expect(await passOwner(reidPass, parseAccessKeys(`mat=${MAT}`))).toBeNull();
    // Reid's key changed: same.
    expect(await passOwner(reidPass, parseAccessKeys(`reid=${REID}-new`))).toBeNull();
  });
});

describe("closedDoorHtml", () => {
  test("escapes the message", () => {
    expect(closedDoorHtml("<b>hi</b>")).not.toContain("<b>hi</b>");
  });
});

describe("isVercelSystemPath", () => {
  test("lets Vercel's own toolbar and analytics paths through", () => {
    expect(isVercelSystemPath("/.well-known/vercel-user-meta")).toBe(true);
    expect(isVercelSystemPath("/_vercel/insights/view")).toBe(true);
  });

  test("never matches the app's pages or API", () => {
    for (const path of ["/", "/preview-login", "/api/preview-login", "/api/trpc/x", "/_next/static/a.js", "/_vercelx", "/.well-known/other"]) {
      expect(isVercelSystemPath(path)).toBe(false);
    }
  });
});
