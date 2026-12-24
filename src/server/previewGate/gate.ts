/**
 * The preview gate: every Vercel preview is closed to anyone without a
 * preview code.
 *
 * 1. Any page on a preview shows the closed door: one box for a preview code.
 * 2. The code goes to /api/preview-pass on that same preview. A right code
 *    sets a 30-day pass cookie and lands on the test-user picker
 *    (Nova, Casey, Dana, Vic). Nobody's real account is involved.
 * 3. Codes live in the PREVIEW_PASSCODES env var (Vercel, Preview only), one
 *    per person: `mat=some long phrase,reid=another long phrase`. Taking a
 *    name out ends that person's passes on the next deploy.
 *
 * Nothing in a link gets anyone in. Automation sends PREVIEW_AUTOMATION_KEY
 * in the x-preview-key header, or in the mv_preview_key cookie when it drives
 * a browser (the preview check). Never in a link.
 * Nothing here runs on production.
 *
 * Runs in middleware, so this file only uses Web Crypto (no node: imports).
 */

export const PASS_COOKIE = "mv_preview_pass";
export const KEY_HEADER = "x-preview-key";
/**
 * The automation key for tests that drive a browser. A browser only sends this
 * to the preview. An extra header goes to every site the page loads from too,
 * like Scryfall's card images, and hands them the key.
 */
export const KEY_COOKIE = "mv_preview_key";
/** Passes last 30 days on a preview. */
export const PASS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Shorter automation keys are ignored, so a placeholder can't open anything. */
export const MIN_KEY_LENGTH = 24;
/** Shorter preview codes are ignored, so a short guessable one can't open anything. */
export const MIN_CODE_LENGTH = 12;
/** Where the closed door's form posts the code. */
export const DOOR_PATH = "/api/preview-pass";

type Env = Record<string, string | undefined>;

/**
 * On for every deploy Vercel builds as a preview. Local dev and the CI jobs
 * that fake a preview (VERCEL_ENV=preview without VERCEL=1) stay open unless
 * PREVIEW_GATE=on, which the gate's own tests use.
 */
export function isPreviewGateOn(env: Env = process.env): boolean {
  if (env.PREVIEW_GATE === "on") return true;
  return env.VERCEL === "1" && env.VERCEL_ENV === "preview";
}

/**
 * Paths the gate never blocks:
 * - Vercel's own (the toolbar and comments check who you are through them,
 *   analytics posts to them). Vercel answers these, not the app.
 * - The door itself, which checks the code.
 * - The logo. Next's image resizer fetches it on its own, without the visitor's
 *   pass, so behind the gate it's a broken image. It's public on the live site.
 */
export function isOpenPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_vercel/") ||
    pathname.startsWith("/.well-known/vercel") ||
    pathname === DOOR_PATH ||
    pathname === "/magicvault-logo.png"
  );
}

/** Lowercase, single spaces: phones capitalize and add spaces on their own. */
export function normalizeCode(code: string): string {
  return code.trim().toLowerCase().replace(/\s+/g, " ");
}

/** `name=code` pairs, comma separated. Bad names and short codes are dropped. */
export function parsePasscodes(raw: string | undefined): Map<string, string> {
  const codes = new Map<string, string>();
  for (const entry of (raw ?? "").split(",")) {
    const at = entry.indexOf("=");
    if (at < 1) continue;
    const name = entry.slice(0, at).trim().toLowerCase();
    const code = normalizeCode(entry.slice(at + 1));
    if (/^[a-z0-9_-]+$/.test(name) && code.length >= MIN_CODE_LENGTH) codes.set(name, code);
  }
  return codes;
}

/** False when no code could work: none are set, or there's no secret to sign passes with. */
export function areCodesSetUp(env: Env = process.env): boolean {
  return parsePasscodes(env.PREVIEW_PASSCODES).size > 0 && Boolean(env.NEXTAUTH_SECRET);
}

/** Whose code this is, or null. Checks every code so timing gives nothing away. */
export function codeOwner(candidate: string | null | undefined, codes: Map<string, string>): string | null {
  if (!candidate) return null;
  const typed = normalizeCode(candidate);
  let owner: string | null = null;
  for (const [name, code] of codes) {
    if (sameText(typed, code) && owner === null) owner = name;
  }
  return owner;
}

/** Compares without stopping at the first different character. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** True when the header or cookie carries the automation key. */
export function isAutomation(candidate: string | null | undefined, env: Env = process.env): boolean {
  const key = env.PREVIEW_AUTOMATION_KEY ?? "";
  if (key.length < MIN_KEY_LENGTH || !candidate) return false;
  return sameText(candidate, key);
}

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  let text = "";
  for (const byte of bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): string | null {
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
    const binary = atob(padded);
    return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export async function hmac(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** The pass cookie: whose code it was, expiry, and a signature with this preview's secret. */
export async function passFor(name: string, secret: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + PASS_MAX_AGE_SECONDS;
  const body = `${toBase64Url(new TextEncoder().encode(name))}.${exp}`;
  return `${body}.${await hmac(secret, `magic-vault-preview-pass:${body}`)}`;
}

/** Whose pass this is, or null if it's missing, forged, expired or their code was taken out. */
export async function passOwner(
  pass: string | undefined,
  secret: string | undefined,
  names: Set<string>,
  now = Date.now(),
): Promise<string | null> {
  if (!pass || !secret) return null;
  const parts = pass.split(".");
  if (parts.length !== 3) return null;
  const [encodedName, expText, sig] = parts as [string, string, string];
  const body = `${encodedName}.${expText}`;
  if (!sameText(sig, await hmac(secret, `magic-vault-preview-pass:${body}`))) return null;
  if (!/^\d+$/.test(expText) || Number(expText) * 1000 <= now) return null;
  const name = fromBase64Url(encodedName);
  return name && names.has(name) ? name : null;
}

/**
 * The page everyone without a pass sees. Plain HTML, so it needs nothing else
 * from the site. Says so when no codes are set up, or every code just looks wrong.
 */
export function closedDoorHtml({ wrongCode = false, env = process.env }: { wrongCode?: boolean; env?: Env } = {}): string {
  const wrong = wrongCode ? `<p class="note" role="alert">That code didn't work. Try again.</p>` : "";
  const notSetUp = areCodesSetUp(env)
    ? ""
    : `<p class="note">No preview codes are set up on this build yet, so nobody can get in.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Closed | Magic Vault preview</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #14101f; color: #f1e9ff; font-family: system-ui, sans-serif; }
  main { max-width: 22rem; padding: 2rem; text-align: center; }
  h1 { font-size: 1.6rem; margin: 0 0 .5rem; }
  p { color: #b9aed1; line-height: 1.5; }
  .note { color: #ff9db8; }
  label { display: block; margin-top: 1rem; text-align: left; font-weight: 600; }
  input { box-sizing: border-box; width: 100%; margin-top: .4rem; padding: .7rem; border-radius: .5rem; border: 1px solid #4a3d66; background: #1f1830; color: #f1e9ff; font-size: 1rem; }
  button { margin-top: 1rem; width: 100%; padding: .7rem 1.4rem; border: 0; border-radius: .5rem; background: #ff5fa2; color: #14101f; font-weight: 600; font-size: 1rem; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>Closed for now</h1>
  <p>This is a private test build of Magic Vault. Enter your preview code, then pick a test user (Nova, Casey, Dana or Vic) like always.</p>
  <p>It remembers this device for 30 days on this preview link.</p>
  ${notSetUp}${wrong}
  <form method="post" action="${DOOR_PATH}">
    <label for="code">Preview code</label>
    <input id="code" name="code" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required>
    <button type="submit">Select user</button>
  </form>
</main>
</body>
</html>`;
}
