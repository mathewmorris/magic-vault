/**
 * The pick-a-test-user login only exists on Vercel preview deploys, and only
 * when it's switched on there on purpose. It fails closed: both have to hold.
 *
 * - VERCEL_ENV must be "preview". Vercel sets it on every deploy (NODE_ENV is
 *   "production" on previews too, so it can't tell them apart). Production is
 *   "production"; local dev, local production builds and the homelab leave it
 *   unset.
 * - PREVIEW_LOGIN must be "on". It's set only on Vercel's Preview environment
 *   and in the CI jobs that drive the login. A .env copied from a preview
 *   (`vercel env pull` writes VERCEL_ENV="preview") doesn't carry it, so a
 *   stray copy on the homelab or a laptop keeps the login off.
 */
export function isPreviewLoginEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.PREVIEW_LOGIN === "on";
}

/**
 * Hosts that serve production. The login refuses requests for them even if the
 * env checks above were ever wrong.
 */
export const PRODUCTION_HOSTS: readonly string[] = [
  "magic-vault.mathewmorris.com",
  "magic-vault-magicians.vercel.app",
  "magic-vault-git-main-magicians.vercel.app",
];

/** The env checks plus: the request isn't for a production host. */
export function isPreviewLoginAllowedFor(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!isPreviewLoginEnabled(env)) return false;
  try {
    return !isProductionHost(new URL(req.url).hostname);
  } catch {
    return false;
  }
}

/** The same check for server pages, which read the host from headers(). */
export function isPreviewLoginOnHost(
  host: string | null,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return isPreviewLoginEnabled(env) && !isProductionHost(host ?? "");
}

export function isProductionHost(host: string): boolean {
  return PRODUCTION_HOSTS.includes(host.toLowerCase().replace(/:\d+$/, ""));
}

/**
 * A form post from another site can't sign someone in as a test user. Browsers
 * always send Origin on a cross-site POST, so a missing Origin is a same-site
 * request or a script, and a script can sign in anyway.
 */
export function isSameOriginPost(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

/**
 * next-auth's `pages` option. Always an object: next-auth spreads our options
 * over its defaults, so `pages: undefined` wipes its own `pages` and
 * /api/auth/signin crashes reading `pages.signIn`.
 */
export function previewAuthPages(
  env: Record<string, string | undefined> = process.env,
): { signIn?: string } {
  return isPreviewLoginEnabled(env) ? { signIn: "/preview-login" } : {};
}
