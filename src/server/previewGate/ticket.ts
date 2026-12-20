/**
 * Sign-in tickets: production's word that someone signed in there, for one
 * preview, for two minutes. Production signs them with its own NEXTAUTH_SECRET
 * and is the only one that can check them (/api/preview-pass/verify), so a
 * preview never holds production's secret.
 */
import { fromBase64Url, hmac, sameText, toBase64Url } from "./gate";
import { isProductionHost } from "~/server/previewLogin/enabled";

export const TICKET_TTL_SECONDS = 120;

export type Ticket = { email: string; host: string; exp: number; jti: string };

type Env = Record<string, string | undefined>;

/**
 * Production issues and checks tickets. PREVIEW_PASS_ISSUER_LOCAL=on lets a
 * local CI build stand in for production; it's never set on Vercel.
 */
export function isIssuer(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.PREVIEW_PASS_ISSUER_LOCAL === "on";
}

/**
 * Hosts a ticket may be issued for: this project's Vercel previews, and
 * localhost when CI stands in for production. Never a production host, so
 * the sign-in can't be bounced anywhere else.
 */
export function isPreviewHost(host: string, env: Env = process.env): boolean {
  const name = host.toLowerCase();
  if (isProductionHost(name)) return false;
  if (env.PREVIEW_PASS_ISSUER_LOCAL === "on" && /^localhost(:\d+)?$/.test(name)) return true;
  return /^magic-vault-[a-z0-9-]+-magicians\.vercel\.app$/.test(name);
}

export async function signTicket(ticket: Ticket, secret: string): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(ticket)));
  return `${body}.${await hmac(secret, `magic-vault-preview-ticket:${body}`)}`;
}

export async function readTicket(token: string, secret: string, now = Date.now()): Promise<Ticket | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  if (!sameText(sig, await hmac(secret, `magic-vault-preview-ticket:${body}`))) return null;
  const text = fromBase64Url(body);
  if (!text) return null;
  try {
    const ticket = JSON.parse(text) as Partial<Ticket>;
    if (
      typeof ticket.email !== "string" ||
      typeof ticket.host !== "string" ||
      typeof ticket.exp !== "number" ||
      typeof ticket.jti !== "string"
    ) {
      return null;
    }
    if (ticket.exp * 1000 <= now) return null;
    return { email: ticket.email, host: ticket.host, exp: ticket.exp, jti: ticket.jti };
  } catch {
    return null;
  }
}
