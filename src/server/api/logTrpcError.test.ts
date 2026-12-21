import { TRPCError } from "@trpc/server";

import { buildTrpcErrorLog, logTrpcError, scrub } from "./logTrpcError";

describe("buildTrpcErrorLog", () => {
  test("logs a server fault as an error with its cause and stack", () => {
    const cause = Object.assign(new Error("Can't reach database server"), {
      name: "PrismaClientInitializationError",
      code: "P1001",
    });
    const error = new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "boom", cause });

    const { level, entry } = buildTrpcErrorLog({
      error,
      path: "judgeCall.ask",
      type: "mutation",
      signedIn: true,
    });

    expect(level).toBe("error");
    expect(entry).toMatchObject({
      path: "judgeCall.ask",
      type: "mutation",
      code: "INTERNAL_SERVER_ERROR",
      signedIn: true,
      message: "boom",
      cause: "PrismaClientInitializationError",
      prismaCode: "P1001",
    });
    expect(entry.stack).toContain("Can't reach database server");
  });

  test("logs a signed-out call as a warning with no stack", () => {
    const error = new TRPCError({ code: "UNAUTHORIZED" });

    const { level, entry } = buildTrpcErrorLog({
      error,
      path: "judgeCall.report",
      type: "mutation",
      signedIn: false,
    });

    expect(level).toBe("warn");
    expect(entry.code).toBe("UNAUTHORIZED");
    expect(entry.signedIn).toBe(false);
    expect(entry.stack).toBeUndefined();
  });

  test("never lets an email address into the log", () => {
    const error = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Unique constraint failed for reid@example.com",
    });

    const { entry } = buildTrpcErrorLog({ error, path: undefined, type: "query", signedIn: true });

    expect(entry.path).toBe("<no-path>");
    expect(JSON.stringify(entry)).not.toContain("reid@example.com");
    expect(entry.message).toContain("[email]");
  });
});

describe("scrub", () => {
  test("cuts long text", () => {
    expect(scrub("a".repeat(20), 5)).toBe("aaaaa…");
  });
});

describe("logTrpcError", () => {
  test("writes errors with console.error and client problems with console.warn", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);

    logTrpcError({
      error: new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "boom" }),
      path: "deck.get",
      type: "query",
      signedIn: true,
    });
    logTrpcError({
      error: new TRPCError({ code: "NOT_FOUND" }),
      path: "deck.get",
      type: "query",
      signedIn: true,
    });

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("[trpc] INTERNAL_SERVER_ERROR on deck.get"));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("[trpc] NOT_FOUND on deck.get"));

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
