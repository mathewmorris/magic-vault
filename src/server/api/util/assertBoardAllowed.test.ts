import { TRPCError } from "@trpc/server";

import { assertBoardAllowed } from "./assertBoardAllowed";

describe("assertBoardAllowed", () => {
  test("refuses the sideboard in formats without one", () => {
    for (const format of ["commander", "brawl", "oathbreaker"]) {
      expect(() => assertBoardAllowed(format, "side")).toThrow(TRPCError);
    }
    expect(() => assertBoardAllowed("commander", "side")).toThrow(
      "Commander decks don't have a sideboard, so cards can't go there.",
    );
  });

  test("allows the sideboard in formats with one, and every other board anywhere", () => {
    expect(() => assertBoardAllowed("modern", "side")).not.toThrow();
    expect(() => assertBoardAllowed("commander", "main")).not.toThrow();
    expect(() => assertBoardAllowed("commander", "commander")).not.toThrow();
  });
});
