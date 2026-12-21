import { type TRPCError } from "@trpc/server";

/**
 * Logs a failed tRPC call so it shows up in Vercel runtime logs.
 *
 * Server faults (INTERNAL_SERVER_ERROR, TIMEOUT, ...) log as errors with a stack.
 * Caller problems (signed out, bad input, not found, ...) log as warnings with no stack,
 * so a "button does nothing" report can still be traced to e.g. UNAUTHORIZED.
 *
 * Never logs the call's input, and scrubs email addresses from message and stack,
 * so no personal data lands in the logs.
 */

const CLIENT_CODES = new Set<TRPCError["code"]>([
  "PARSE_ERROR",
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "METHOD_NOT_SUPPORTED",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "PAYLOAD_TOO_LARGE",
  "UNPROCESSABLE_CONTENT",
  "TOO_MANY_REQUESTS",
  "CLIENT_CLOSED_REQUEST",
]);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const MAX_MESSAGE = 1000;
const MAX_STACK = 4000;

export function scrub(text: string, max: number): string {
  const clean = text.replace(EMAIL, "[email]");
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export interface TrpcErrorLogInput {
  error: TRPCError;
  path: string | undefined;
  type: string;
  signedIn: boolean;
}

export interface TrpcErrorLogEntry {
  path: string;
  type: string;
  code: TRPCError["code"];
  signedIn: boolean;
  message: string;
  cause?: string;
  prismaCode?: string;
  stack?: string;
}

export function buildTrpcErrorLog({
  error,
  path,
  type,
  signedIn,
}: TrpcErrorLogInput): { level: "error" | "warn"; entry: TrpcErrorLogEntry } {
  const level = CLIENT_CODES.has(error.code) ? "warn" : "error";
  const cause: unknown = error.cause;
  const entry: TrpcErrorLogEntry = {
    path: path ?? "<no-path>",
    type,
    code: error.code,
    signedIn,
    message: scrub(error.message, MAX_MESSAGE),
  };

  if (cause instanceof Error && cause !== error) {
    entry.cause = cause.name;
    const prismaCode = (cause as { code?: unknown }).code;
    if (typeof prismaCode === "string") entry.prismaCode = prismaCode;
  }

  if (level === "error") {
    const stack = (cause instanceof Error ? cause.stack : undefined) ?? error.stack;
    if (stack) entry.stack = scrub(stack, MAX_STACK);
  }

  return { level, entry };
}

export function logTrpcError(input: TrpcErrorLogInput): void {
  const { level, entry } = buildTrpcErrorLog(input);
  const line = `[trpc] ${entry.code} on ${entry.path}: ${JSON.stringify(entry)}`;
  if (level === "error") {
    console.error(line);
  } else {
    console.warn(line);
  }
}
