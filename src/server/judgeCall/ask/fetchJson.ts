/**
 * Small JSON fetch for Judge Call's Ask answers (Commander Spellbook, EDHREC):
 * a timeout, a polite User-Agent, a memory cache per server instance, and
 * Next's data cache on Vercel so the same lookup isn't repeated all day.
 */

export const ASK_HEADERS = {
  "User-Agent": "MagicVault/1.0 (+https://github.com/mathewmorris/magic-vault)",
  Accept: "application/json",
};

const TIMEOUT_MS = 6_000;
const MAX_ENTRIES = 300;

export type FetchJsonResult =
  | { status: "ok"; data: unknown }
  | { status: "not-found" }
  | { status: "bad-request" }
  | { status: "unavailable" };

type Entry = { at: number; result: FetchJsonResult };
const memory = new Map<string, Entry>();

/** Forget everything cached in memory (tests). */
export function clearAskCache() {
  memory.clear();
}

export async function fetchJson(
  url: string,
  { ttlMs, fetchImpl = fetch }: { ttlMs: number; fetchImpl?: typeof fetch },
): Promise<FetchJsonResult> {
  const hit = memory.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.result;

  let result: FetchJsonResult;
  try {
    const response = await fetchImpl(url, {
      headers: ASK_HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: Math.round(ttlMs / 1000) },
    } as RequestInit);
    if (response.ok) result = { status: "ok", data: await response.json() };
    else if (response.status === 404) result = { status: "not-found" };
    else if (response.status === 400) result = { status: "bad-request" };
    else result = { status: "unavailable" };
  } catch {
    result = { status: "unavailable" };
  }

  // Outages aren't remembered, so the next question tries again.
  if (result.status !== "unavailable") {
    if (memory.size >= MAX_ENTRIES) {
      const oldest: string | undefined = [...memory.keys()][0];
      if (oldest !== undefined) memory.delete(oldest);
    }
    memory.set(url, { at: Date.now(), result });
  }
  return result;
}
