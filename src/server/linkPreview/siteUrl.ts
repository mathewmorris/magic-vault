/**
 * The site's public origin, used as Next's metadataBase so link previews
 * (og:image, og:url) get absolute URLs that chat apps can fetch.
 *
 * - Vercel production: the production domain (VERCEL_PROJECT_PRODUCTION_URL).
 * - Vercel preview: this deployment's own URL (VERCEL_URL), so a shared
 *   preview link previews with images from that same deployment.
 * - Anywhere else (homelab, local): NEXTAUTH_URL, which those deploys already
 *   set to their public address. Next's own fallback would be localhost.
 */
export function siteUrl(env: Record<string, string | undefined> = process.env): URL {
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL
      : env.VERCEL
        ? env.VERCEL_URL
        : undefined;
  if (host) return new URL(`https://${host}`);

  if (env.NEXTAUTH_URL) {
    try {
      return new URL(new URL(env.NEXTAUTH_URL).origin);
    } catch {
      // Not a full URL, fall through.
    }
  }
  return new URL(`http://localhost:${env.PORT ?? 3000}`);
}
