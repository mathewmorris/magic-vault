/**
 * The preview gate: every Vercel preview is closed to anyone who isn't on the
 * list. Listed people each have their own key, set in PREVIEW_ACCESS_KEYS on
 * Vercel's Preview environment:
 *
 *   PREVIEW_ACCESS_KEYS=mat=<key>,reid=<key>,ci=<key>
 *
 * A listed person opens any preview link with `?preview_key=<their key>` once,
 * or types the key on the closed-door page, and gets a pass cookie for that
 * preview. Automation (Playwright, the look check) sends the key in the
 * `x-preview-key` header instead. Taking someone off the list, or changing
 * their key, ends their passes on the next deploy.
 *
 * Runs in middleware, so this file only uses Web Crypto (no node: imports).
 */

export const PASS_COOKIE = "mv_preview_pass";
export const KEY_PARAM = "preview_key";
export const KEY_HEADER = "x-preview-key";
export const GATE_PATH = "/preview-gate";
/** Passes last 30 days on a preview. */
export const PASS_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Shorter keys are ignored, so a typo'd or placeholder key can't open anything. */
export const MIN_KEY_LENGTH = 24;

type Env = Record<string, string | undefined>;

/**
 * Vercel's own paths on every deployment (the toolbar and comments check who
 * you are through them, and analytics posts to them). Vercel answers these,
 * not the app, so letting them through opens nothing of Magic Vault's.
 */
export function isVercelSystemPath(pathname: string): boolean {
  return pathname.startsWith("/_vercel/") || pathname.startsWith("/.well-known/vercel");
}

/**
 * On for every deploy Vercel builds as a preview. Local dev and the CI jobs
 * that fake a preview (VERCEL_ENV=preview without VERCEL=1) stay open unless
 * PREVIEW_GATE=on, which the gate's own tests use.
 */
export function isPreviewGateOn(env: Env = process.env): boolean {
  if (env.PREVIEW_GATE === "on") return true;
  return env.VERCEL === "1" && env.VERCEL_ENV === "preview";
}

/** `name=key` pairs, comma separated. Bad or short entries are skipped. */
export function parseAccessKeys(raw: string | undefined): Map<string, string> {
  const keys = new Map<string, string>();
  for (const entry of (raw ?? "").split(",")) {
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    const name = entry.slice(0, eq).trim().toLowerCase();
    const key = entry.slice(eq + 1).trim();
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) continue;
    if (key.length < MIN_KEY_LENGTH) continue;
    keys.set(name, key);
  }
  return keys;
}

/** Compares without stopping at the first different character. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Who a key belongs to, or null if it isn't on the list. */
export function keyOwner(candidate: string | null | undefined, keys: Map<string, string>): string | null {
  if (!candidate || candidate.length < MIN_KEY_LENGTH) return null;
  let owner: string | null = null;
  for (const [name, key] of keys) {
    if (sameText(candidate, key)) owner = name;
  }
  return owner;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(key: string, name: string): Promise<string> {
  const encoder = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(`magic-vault-preview-pass:${name}`));
  return toBase64Url(mac);
}

/** The pass cookie's value: the person's name, signed with their own key. */
export async function passFor(name: string, keys: Map<string, string>): Promise<string | null> {
  const key = keys.get(name);
  if (!key) return null;
  return `${name}.${await sign(key, name)}`;
}

/** Who a pass cookie belongs to, or null if it's missing, forged or stale. */
export async function passOwner(pass: string | undefined, keys: Map<string, string>): Promise<string | null> {
  if (!pass) return null;
  const dot = pass.indexOf(".");
  if (dot <= 0) return null;
  const name = pass.slice(0, dot);
  const expected = await passFor(name, keys);
  return expected !== null && sameText(pass, expected) ? name : null;
}

/** The page strangers see. Plain HTML, so it needs nothing else from the site. */
export function closedDoorHtml(message?: string): string {
  const note = message ? `<p class="note">${escapeHtml(message)}</p>` : "";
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
  details { margin-top: 1.5rem; color: #b9aed1; }
  summary { cursor: pointer; }
  form { display: flex; gap: .5rem; margin-top: 1rem; }
  input { flex: 1; min-width: 0; padding: .6rem .75rem; border-radius: .5rem; border: 1px solid #4b3d6b; background: #1f182f; color: inherit; }
  button { padding: .6rem 1rem; border-radius: .5rem; border: 0; background: #ff5fa2; color: #14101f; font-weight: 600; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>Closed for now</h1>
  <p>This is a private test build of Magic Vault.</p>
  <p>Got a link from Mat? Tap it again to get back in. If it's been a while, links run out after 30 days, so just ask Mat for a fresh one.</p>
  ${note}
  <details>
    <summary>Have a key?</summary>
    <form method="post" action="${GATE_PATH}">
      <input type="password" name="key" placeholder="Your key" aria-label="Your key" autocomplete="off" required>
      <button type="submit">Go in</button>
    </form>
  </details>
</main>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
