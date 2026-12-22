/**
 * The preview gate: every Vercel preview is closed to anyone who isn't on the
 * list. Listed people sign in with their normal Magic Vault account:
 *
 * 1. The closed-door page's Sign in button goes to production
 *    (/api/preview-pass, see ./ticket.ts), which signs them in as usual.
 * 2. Production hands back a two-minute, one-use ticket naming their email,
 *    bound to that one preview.
 * 3. The preview (/api/preview-pass/callback) asks production whether the
 *    ticket is real, checks the email is on PREVIEW_ALLOWED_EMAILS, and sets
 *    a 30-day pass cookie.
 *
 * A forwarded link carries nothing that gets anyone in. Automation (the look
 * check) sends PREVIEW_AUTOMATION_KEY in the x-preview-key header, never in a
 * link. Taking someone off the list ends their passes on the next deploy.
 *
 * Runs in middleware, so this file only uses Web Crypto (no node: imports).
 */

export const PASS_COOKIE = "mv_preview_pass";
export const KEY_HEADER = "x-preview-key";
/** Passes last 30 days on a preview. */
export const PASS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Shorter automation keys are ignored, so a placeholder can't open anything. */
export const MIN_KEY_LENGTH = 24;
/** Where listed people sign in. */
export const DEFAULT_ISSUER = "https://magic-vault.mathewmorris.com";
export const ISSUE_PATH = "/api/preview-pass";
export const CALLBACK_PATH = "/api/preview-pass/callback";
export const VERIFY_PATH = "/api/preview-pass/verify";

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
 * - The sign-in hand-off: the callback does its own checks, and the ticket
 *   routes only answer on production (or CI's stand-in), 404 on previews.
 */
export function isOpenPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_vercel/") ||
    pathname.startsWith("/.well-known/vercel") ||
    pathname === ISSUE_PATH ||
    pathname === CALLBACK_PATH ||
    pathname === VERIFY_PATH
  );
}

/** Lowercased emails, comma separated. */
export function parseAllowlist(raw: string | undefined): Set<string> {
  const emails = new Set<string>();
  for (const entry of (raw ?? "").split(",")) {
    const email = entry.trim().toLowerCase();
    if (/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) emails.add(email);
  }
  return emails;
}

export function issuerOrigin(env: Env = process.env): string {
  return (env.PREVIEW_PASS_ISSUER ?? DEFAULT_ISSUER).replace(/\/+$/, "");
}

/** Compares without stopping at the first different character. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** True when the header carries the automation key. */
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

/** The pass cookie: email, expiry, and a signature with this preview's secret. */
export async function passFor(email: string, secret: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + PASS_MAX_AGE_SECONDS;
  const body = `${toBase64Url(new TextEncoder().encode(email))}.${exp}`;
  return `${body}.${await hmac(secret, `magic-vault-preview-pass:${body}`)}`;
}

/** Whose pass this is, or null if it's missing, forged, expired or they're off the list. */
export async function passOwner(
  pass: string | undefined,
  secret: string | undefined,
  allowlist: Set<string>,
  now = Date.now(),
): Promise<string | null> {
  if (!pass || !secret) return null;
  const parts = pass.split(".");
  if (parts.length !== 3) return null;
  const [encodedEmail, expText, sig] = parts as [string, string, string];
  const body = `${encodedEmail}.${expText}`;
  if (!sameText(sig, await hmac(secret, `magic-vault-preview-pass:${body}`))) return null;
  if (!/^\d+$/.test(expText) || Number(expText) * 1000 <= now) return null;
  const email = fromBase64Url(encodedEmail);
  return email && allowlist.has(email.toLowerCase()) ? email : null;
}

export type ClosedDoorNote = "signed-out" | "not-listed" | "failed";

/** The page strangers see. Plain HTML, so it needs nothing else from the site. */
export function closedDoorHtml(signInUrl: string, note: ClosedDoorNote = "signed-out", email?: string): string {
  const message =
    note === "not-listed"
      ? `<p class="note">${escapeHtml(email ?? "That account")} isn't on the list for test builds. Ask Mat to add you.</p>`
      : note === "failed"
        ? `<p class="note">That sign-in didn't go through. Try again.</p>`
        : "";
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
  a.button { display: inline-block; margin-top: 1rem; padding: .7rem 1.4rem; border-radius: .5rem; background: #ff5fa2; color: #14101f; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>Closed for now</h1>
  <p>This is a private test build of Magic Vault. Sign in once so it knows it's you, then pick a test user (Nova, Casey, Dana or Vic) like always. Your own account and decks stay out of it.</p>
  <p>It remembers you for 30 days.</p>
  ${message}
  <a class="button" href="${escapeHtml(signInUrl)}">Sign in</a>
</main>
</body>
</html>`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
