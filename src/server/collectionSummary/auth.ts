import { createHash, timingSafeEqual } from "node:crypto";

export const MIN_TOKEN_LENGTH = 32;

export type SummaryConfig = { token: string; collectionId: string };

/**
 * The endpoint's settings, or null when it is off: both variables must be
 * set and not blank, and the token at least 32 characters. Read on every
 * request, so changing the environment needs no rebuild.
 */
export function readConfig(source: Record<string, string | undefined> = process.env): SummaryConfig | null {
  const token = source.COLLECTION_SUMMARY_TOKEN?.trim();
  const collectionId = source.COLLECTION_SUMMARY_COLLECTION_ID?.trim();
  if (!token || !collectionId || token.length < MIN_TOKEN_LENGTH) return null;
  return { token, collectionId };
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** True when the Authorization header is `Bearer <token>`. Compares equal-length digests in constant time. */
export function isAuthorized(header: string | null, token: string): boolean {
  const match = /^Bearer ([^\s]+)$/i.exec(header ?? "");
  const given = match?.[1] ?? "";
  // Always compare, so a malformed header takes the same path as a wrong one.
  const same = timingSafeEqual(digest(given), digest(token));
  return match !== null && same;
}
