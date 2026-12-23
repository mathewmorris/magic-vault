/**
 * Which deploy this code came from (issue 133). next.config.js bakes it in at
 * build time as NEXT_PUBLIC_BUILD_ID, from Vercel's deployment id (or the
 * commit when that's missing), so the page a browser loaded and the server
 * answering /api/version each know their own deploy. Empty off Vercel (local
 * dev, the homelab), and then the update notice stays quiet.
 */
export function currentBuildId(): string {
  // Written out literally so Next inlines it.
  return (process.env.NEXT_PUBLIC_BUILD_ID ?? "").trim();
}
