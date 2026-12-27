import prismaMock from "singleton";

import { assertCommanderAllowed } from "./assertCommanderAllowed";

const card = (id: string, oracle_text: string) => ({ id, name: id, type_line: "Legendary Creature", oracle_text, card_faces: null });
const CARDS = [card("plain", ""), card("partner-a", "Partner"), card("partner-b", "Partner"), card("bolt", "Deal 3 damage.")];

/** Puts these cards in the zone, one copy each, and tries to add another. */
const add = (zone: string[], cardId: string, { count = 1, format = "commander", board = "commander" } = {}) => {
  prismaMock.cardsOnDecks.findMany.mockResolvedValue(zone.map((id) => ({ cardId: id, count: 1 })) as never);
  prismaMock.card.findMany.mockResolvedValue(CARDS as never);
  return assertCommanderAllowed(prismaMock, { id: "deck", format }, board, [{ cardId, count }]);
};

describe("assertCommanderAllowed", () => {
  test("allows one commander, and a pair", async () => {
    await expect(add([], "plain")).resolves.toBeUndefined();
    await expect(add(["partner-a"], "partner-b")).resolves.toBeUndefined();
  });

  test("refuses a second that doesn't pair, a third, and a second copy", async () => {
    await expect(add(["plain"], "bolt")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(add(["partner-a", "partner-b"], "bolt")).rejects.toThrow("This deck already has two commanders, so bolt can't be one too.");
    await expect(add(["plain"], "plain")).rejects.toThrow("plain is already the commander, and only one copy can be.");
    await expect(add([], "plain", { count: 2 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("doesn't look when the board or the format has no such rule", async () => {
    jest.clearAllMocks();
    await add([], "bolt", { board: "main" });
    await add([], "bolt", { format: "modern", count: 4 });
    expect(prismaMock.cardsOnDecks.findMany).not.toHaveBeenCalled();
  });
});
