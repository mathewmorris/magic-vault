/**
 * Made-up EDHREC picks for previews, so opening a deck on one (by hand or by
 * a test) never asks the real site. EDHREC has no official API, and it
 * started turning our previews away on Dec 23, 2026.
 *
 * Only a preview gets them. Production, local dev and self-hosted copies ask
 * EDHREC. It fails toward the real site: VERCEL_ENV has to be exactly
 * "preview" (Vercel sets it on every deploy, and the CI jobs that fake a
 * preview set it too), and a production host always gets the real one, even
 * if that were ever wrong. Read on each request, never baked into a build.
 */
import { isProductionHost } from "~/server/previewLogin/enabled";

export function usesEdhrecStandIn(
  host: string | null,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.VERCEL_ENV === "preview" && !isProductionHost(host ?? "");
}

/** Real cards, so they have pictures and can be added, but nobody's real picks. */
const PICKS = ["Kaya's Ghostform", "Seal of Primordium", "Animate Dead", "Arcane Signet", "Sol Ring", "Command Tower"];
const COMMANDERS = ["Muldrotha, the Gravetide", "Atraxa, Praetors' Voice"];

const views = (names: string[]) =>
  names.map((name, i) => ({ name, synergy: 0.5 - i / 20, num_decks: 70 - i, potential_decks: 100 }));

/** Test data in the shape of EDHREC's page JSON, so it goes through the same reading code. */
export function standInPage(kind: "commanders" | "cards"): unknown {
  const picks = { tag: "highsynergycards", header: "High Synergy Cards", cardviews: views(PICKS) };
  const leaders = { tag: "topcommanders", header: "Top Commanders", cardviews: views(COMMANDERS) };
  return { container: { json_dict: { cardlists: kind === "cards" ? [picks, leaders] : [picks] } } };
}
