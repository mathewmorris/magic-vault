import { ISSUE_PATH, issuerOrigin } from "./gate";

/** Where the closed-door page's Sign in button goes, to come back to `back`. */
export function signInUrlFor(back: string, env: Record<string, string | undefined> = process.env): string {
  return `${issuerOrigin(env)}${ISSUE_PATH}?to=${encodeURIComponent(back)}`;
}
