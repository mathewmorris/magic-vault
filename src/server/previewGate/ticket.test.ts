import { isIssuer, isPreviewHost, readTicket, signTicket } from "./ticket";

const SECRET = "prod-secret";
const soon = () => Math.floor(Date.now() / 1000) + 60;
const ticket = () => ({ email: "reid@example.com", host: "magic-vault-git-x-magicians.vercel.app", exp: soon(), jti: "abc" });

describe("isIssuer", () => {
  test("only production, or CI standing in for it", () => {
    expect(isIssuer({ VERCEL_ENV: "production" })).toBe(true);
    expect(isIssuer({ PREVIEW_PASS_ISSUER_LOCAL: "on" })).toBe(true);
    expect(isIssuer({ VERCEL_ENV: "preview" })).toBe(false);
    expect(isIssuer({})).toBe(false);
  });
});

describe("isPreviewHost", () => {
  test("takes this project's previews", () => {
    expect(isPreviewHost("magic-vault-git-preview-gate-magicians.vercel.app", {})).toBe(true);
    expect(isPreviewHost("magic-vault-e18peupw4-magicians.vercel.app", {})).toBe(true);
  });

  test("refuses production, other sites and lookalikes", () => {
    for (const host of [
      "magic-vault.mathewmorris.com",
      "magic-vault-magicians.vercel.app",
      "magic-vault-git-main-magicians.vercel.app",
      "evil.com",
      "magic-vault-x-magicians.vercel.app.evil.com",
      "other-x-magicians.vercel.app",
      "localhost:3000",
    ]) {
      expect(isPreviewHost(host, {})).toBe(false);
    }
  });

  test("takes localhost only when CI stands in for production", () => {
    expect(isPreviewHost("localhost:3000", { PREVIEW_PASS_ISSUER_LOCAL: "on" })).toBe(true);
  });
});

describe("tickets", () => {
  test("a signed ticket reads back", async () => {
    const t = ticket();
    expect(await readTicket(await signTicket(t, SECRET), SECRET)).toEqual(t);
  });

  test("tampered, wrong-secret and expired tickets fail", async () => {
    const token = await signTicket(ticket(), SECRET);
    expect(await readTicket(token, "other")).toBeNull();
    expect(await readTicket(`x${token}`, SECRET)).toBeNull();
    expect(await readTicket("junk", SECRET)).toBeNull();
    expect(await readTicket(token, SECRET, Date.now() + 5 * 60 * 1000)).toBeNull();
  });
});
