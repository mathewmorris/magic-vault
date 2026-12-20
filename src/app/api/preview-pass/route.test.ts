import { getServerAuthSession } from "~/server/auth";
import { readTicket } from "~/server/previewGate/ticket";

import { GET } from "./route";

jest.mock("~/server/auth", () => ({ getServerAuthSession: jest.fn() }));
jest.mock("~/server/db", () => ({ prisma: {} }));

const session = getServerAuthSession as unknown as jest.Mock;
const env = process.env as Record<string, string | undefined>;
const saved = { VERCEL_ENV: env.VERCEL_ENV, NEXTAUTH_SECRET: env.NEXTAUTH_SECRET };

const PROD = "https://magic-vault.mathewmorris.com";
const PREVIEW = "https://magic-vault-git-x-magicians.vercel.app";
const ask = (to: string) => new Request(`${PROD}/api/preview-pass?to=${encodeURIComponent(to)}`);

beforeEach(() => {
  env.VERCEL_ENV = "production";
  env.NEXTAUTH_SECRET = "prod-secret";
  session.mockReset();
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
});

test("is a 404 anywhere but production", async () => {
  env.VERCEL_ENV = "preview";
  expect((await GET(ask(`${PREVIEW}/`))).status).toBe(404);
  expect(session).not.toHaveBeenCalled();
});

test("refuses to send anyone anywhere but this project's previews", async () => {
  for (const to of ["https://evil.com/", "http://magic-vault-git-x-magicians.vercel.app/", `${PROD}/`, "nope"]) {
    expect((await GET(ask(to))).status).toBe(400);
  }
  expect(session).not.toHaveBeenCalled();
});

test("signed out: goes to the normal sign-in, then back here", async () => {
  session.mockResolvedValue(null);
  const res = await GET(ask(`${PREVIEW}/decks`));
  expect(res.status).toBe(303);
  const location = new URL(res.headers.get("location") ?? "");
  expect(location.pathname).toBe("/api/auth/signin");
  expect(location.searchParams.get("callbackUrl")).toContain("/api/preview-pass?to=");
});

test("signed in: back to the preview with a ticket for that preview", async () => {
  session.mockResolvedValue({ user: { id: "u1", email: "Reid@Example.com" }, expires: "" });
  const res = await GET(ask(`${PREVIEW}/decks?x=1`));
  expect(res.status).toBe(303);
  const location = new URL(res.headers.get("location") ?? "");
  expect(location.origin).toBe(PREVIEW);
  expect(location.pathname).toBe("/api/preview-pass/callback");
  expect(location.searchParams.get("next")).toBe("/decks?x=1");
  const ticket = await readTicket(location.searchParams.get("ticket") ?? "", "prod-secret");
  expect(ticket?.email).toBe("reid@example.com");
  expect(ticket?.host).toBe("magic-vault-git-x-magicians.vercel.app");
});
