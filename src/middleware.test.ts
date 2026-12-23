/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";

import { passFor } from "~/server/previewGate/gate";

import { middleware } from "./middleware";

const env = process.env as Record<string, string | undefined>;
const keys = ["PREVIEW_GATE", "PREVIEW_PASSCODES", "PREVIEW_AUTOMATION_KEY", "NEXTAUTH_SECRET", "VERCEL", "VERCEL_ENV"] as const;
const saved = Object.fromEntries(keys.map((k) => [k, env[k]]));

const PREVIEW = "https://magic-vault-git-x-magicians.vercel.app";
const KEY = "automation-key-0123456789abcdef+/=";

const visit = (headers: Record<string, string> = {}, base = PREVIEW) =>
  middleware(new NextRequest(`${base}/decks`, { headers: { accept: "text/html", ...headers } }));

/** NextResponse.next() marks itself with this header. */
const letIn = (res: Response) => res.headers.get("x-middleware-next") === "1";

beforeEach(() => {
  delete env.PREVIEW_GATE;
  env.VERCEL = "1";
  env.VERCEL_ENV = "preview";
  env.PREVIEW_PASSCODES = "reid=tidal moss ember crane";
  env.PREVIEW_AUTOMATION_KEY = KEY;
  env.NEXTAUTH_SECRET = "preview-secret";
});

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
});

test("a stranger gets the door", async () => {
  const res = await visit();
  expect(res.status).toBe(401);
  expect(await res.text()).toContain("Closed for now");
});

test("someone with a pass gets in", async () => {
  expect(letIn(await visit({ cookie: `mv_preview_pass=${await passFor("reid", "preview-secret")}` }))).toBe(true);
});

test("automation gets in with its key in the header or the cookie, and a wrong one doesn't", async () => {
  expect(letIn(await visit({ "x-preview-key": KEY }))).toBe(true);
  expect(letIn(await visit({ cookie: `mv_preview_key=${encodeURIComponent(KEY)}` }))).toBe(true);
  expect((await visit({ cookie: "mv_preview_key=nope-nope-nope-nope-nope-nope" })).status).toBe(401);
  expect((await visit({ cookie: "mv_preview_key=" })).status).toBe(401);
});

test("production never sees the door", async () => {
  expect(letIn(await visit({}, "https://magic-vault.mathewmorris.com"))).toBe(true);
  env.VERCEL_ENV = "production";
  expect(letIn(await visit())).toBe(true);
});
