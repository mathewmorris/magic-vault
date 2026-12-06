import prismaMock from "singleton";
import { TRPCError } from "@trpc/server";

import { createInnerTRPCContext } from "../trpc";
import { appRouter } from "../root";
import { resetAskSlots } from "~/server/judgeCall/ask/askLimits";

jest.mock("~/server/judgeCall/ask/findCards", () => ({ findCards: jest.fn() }));
jest.mock("~/server/judgeCall/ask/spellbook", () => ({ combosWith: jest.fn() }));
jest.mock("~/server/judgeCall/ask/edhrec", () => ({ synergyFor: jest.fn() }));
jest.mock("~/server/rulings/cardRulings", () => ({
  rulingOracleIds: jest.fn(() => ["o-1"]),
  rulingsFromDb: jest.fn(() => Promise.resolve([{ published_at: "2024-01-01", comment: "A ruling." }])),
}));

import { findCards } from "~/server/judgeCall/ask/findCards";
import { combosWith } from "~/server/judgeCall/ask/spellbook";

const findCardsMock = findCards as jest.Mock;
const combosMock = combosWith as jest.Mock;

const caller = (signedIn = true) => {
  const ctx = createInnerTRPCContext({
    session: signedIn ? { user: { id: "user123", name: "Reid" }, expires: "1" } : null,
  });
  return appRouter.createCaller({ ...ctx, prisma: prismaMock });
};

const grenade = {
  id: "c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c",
  name: "Goblin Grenade",
  mana_cost: "{R}",
  type_line: "Sorcery",
  oracle_text: "As an additional cost to cast this spell, sacrifice a Goblin.",
  card_faces: null,
  image_uris: { normal: "https://cards.scryfall.io/normal/front/g.jpg" },
  legalities: { commander: "legal" },
  oracle_id: "o-1",
};

const env = { ...process.env };

beforeEach(() => {
  resetAskSlots();
  process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK = "on";
  findCardsMock.mockResolvedValue([grenade]);
  combosMock.mockResolvedValue({ status: "ok", combos: [], total: 0, searchUrl: "https://commanderspellbook.com/search/" });
});

afterEach(() => {
  process.env = { ...env };
});

describe("judgeCall.ask", () => {
  test("answers from card data and never files a report", async () => {
    const answer = await caller().judgeCall.ask({ question: "What does Goblin Grenade do?" });

    expect(answer.cards.map((c) => c.name)).toEqual(["Goblin Grenade"]);
    expect(answer.rulings?.items[0]?.text).toBe("A ruling.");
    expect(findCardsMock).toHaveBeenCalledWith(prismaMock, "What does Goblin Grenade do?");
    expect(prismaMock.judgeCall.create).not.toHaveBeenCalled();
    expect(prismaMock.judgeCall.update).not.toHaveBeenCalled();
  });

  test("is hidden while the flag is off", async () => {
    process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK = "off";
    await expect(caller().judgeCall.ask({ question: "Sol Ring?" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(findCardsMock).not.toHaveBeenCalled();
  });

  test("follows the AI scan debug flag when its own is unset", async () => {
    delete process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK;
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "on";
    await expect(caller().judgeCall.ask({ question: "Goblin Grenade" })).resolves.toBeTruthy();
  });

  test("signed-out visitors can't ask", async () => {
    await expect(caller(false).judgeCall.ask({ question: "Sol Ring?" })).rejects.toBeInstanceOf(TRPCError);
  });

  test("empty and very long questions are turned away", async () => {
    await expect(caller().judgeCall.ask({ question: "   " })).rejects.toBeInstanceOf(TRPCError);
    await expect(caller().judgeCall.ask({ question: "x".repeat(501) })).rejects.toBeInstanceOf(TRPCError);
  });

  test("slows down rapid fire", async () => {
    for (let i = 0; i < 6; i++) await caller().judgeCall.ask({ question: "Goblin Grenade" });
    await expect(caller().judgeCall.ask({ question: "Goblin Grenade" })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });
});
