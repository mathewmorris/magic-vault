/**
 * @jest-environment node
 */
import { PASS_COOKIE, parsePasscodes, passOwner } from "~/server/previewGate/gate";

import { GET, POST } from "./route";

const env = process.env as Record<string, string | undefined>;
const keys = ["PREVIEW_GATE", "PREVIEW_PASSCODES", "NEXTAUTH_SECRET", "VERCEL", "VERCEL_ENV"] as const;
const saved = Object.fromEntries(keys.map((k) => [k, env[k]]));

const PREVIEW = "https://magic-vault-git-x-magicians.vercel.app";
const CODES = "mat=blue moose pancakes,reid=tidal moss ember crane";

const post = (code: string, origin: string | null = PREVIEW) =>
  new Request(`${PREVIEW}/api/preview-pass`, {
    method: "POST",
    headers: origin ? { origin } : {},
    body: new URLSearchParams({ code }),
  });

beforeEach(() => {
  env.PREVIEW_GATE = "on";
  env.PREVIEW_PASSCODES = CODES;
  env.NEXTAUTH_SECRET = "preview-secret";
});

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
});

test("a right code sets a pass for that person and goes to the picker", async () => {
  const res = await POST(post("Tidal Moss Ember Crane"));
  expect(res.status).toBe(303);
  expect(new URL(res.headers.get("location")!).pathname).toBe("/preview-login");
  const cookie = res.headers.get("set-cookie") ?? "";
  expect(cookie).toContain(`${PASS_COOKIE}=`);
  expect(cookie.toLowerCase()).toContain("httponly");
  const pass = /mv_preview_pass=([^;]+)/.exec(cookie)![1];
  expect(await passOwner(pass, "preview-secret", new Set(parsePasscodes(CODES).keys()))).toBe("reid");
});

test("a wrong code gets the door again and no cookie", async () => {
  const res = await POST(post("wrong code entirely"));
  expect(res.status).toBe(401);
  expect(await res.text()).toContain("That code didn't work");
  expect(res.headers.get("set-cookie")).toBeNull();
});

test("no codes set means nobody gets in", async () => {
  delete env.PREVIEW_PASSCODES;
  const res = await POST(post("blue moose pancakes"));
  expect(res.status).toBe(401);
  expect(res.headers.get("set-cookie")).toBeNull();
  expect(await res.text()).toContain("No preview codes are set up");
});

test("a post from another site is refused", async () => {
  expect((await POST(post("blue moose pancakes", "https://evil.example"))).status).toBe(403);
});

test("the door doesn't exist where the gate is off or on production", async () => {
  delete env.PREVIEW_GATE;
  expect((await POST(post("blue moose pancakes"))).status).toBe(404);
  expect(GET(new Request(`${PREVIEW}/api/preview-pass`)).status).toBe(404);
  env.PREVIEW_GATE = "on";
  const prod = new Request("https://magic-vault.mathewmorris.com/api/preview-pass", { method: "POST", body: new URLSearchParams({ code: "blue moose pancakes" }) });
  expect((await POST(prod)).status).toBe(404);
});

test("visiting the door shows the code box", async () => {
  const res = GET(new Request(`${PREVIEW}/api/preview-pass`));
  expect(res.status).toBe(401);
  expect(await res.text()).toContain('name="code"');
});
