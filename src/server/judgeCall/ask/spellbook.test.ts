import { clearAskCache } from "./fetchJson";
import { combosWith, readCombos, spellbookQuery } from "./spellbook";

const variant = (id: string, cards: string[], extra: Record<string, unknown> = {}) => ({
  id,
  uses: cards.map((name) => ({ card: { name } })),
  produces: [{ feature: { name: "Win the game" } }],
  manaNeeded: "{U}{U}",
  easyPrerequisites: "Both cards in hand.",
  notablePrerequisites: "",
  description: "Cast one.\nCast the other.",
  ...extra,
});

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response;
}

beforeEach(() => clearAskCache());

describe("spellbookQuery", () => {
  test("asks for every card, quotes stripped", () => {
    expect(spellbookQuery(['Thassa\'s Oracle', 'Some "Odd" Card'])).toBe('card:"Thassa\'s Oracle" card:"Some Odd Card"');
  });
});

describe("readCombos", () => {
  test("keeps combos that use every named card, front faces count", () => {
    const data = {
      count: 3,
      results: [
        variant("1-2", ["Thassa's Oracle", "Demonic Consultation"]),
        variant("3-4", ["Some Other", "Thing"]),
        variant("5-6", ["Thassa's Oracle", "Delver of Secrets // Insectile Aberration"]),
      ],
    };
    const { combos, total } = readCombos(data, ["Thassa's Oracle"], 5);
    expect(combos.map((c) => c.id)).toEqual(["1-2", "5-6"]);
    expect(total).toBe(3);
    expect(combos[0]).toMatchObject({
      url: "https://commanderspellbook.com/combo/1-2/",
      produces: ["Win the game"],
      manaNeeded: "{U}{U}",
      prerequisites: "Both cards in hand.",
      steps: "Cast one.\nCast the other.",
    });
    expect(readCombos(data, ["Thassa's Oracle", "Delver of Secrets"], 5).combos.map((c) => c.id)).toEqual(["5-6"]);
  });

  test("survives junk", () => {
    expect(readCombos(null, ["X"], 3)).toEqual({ combos: [], total: 0 });
    expect(readCombos({ results: [{ id: 5 }, "x"] }, ["X"], 3)).toEqual({ combos: [], total: 0 });
  });

  test("clips long steps", () => {
    const data = { results: [variant("1", ["X"], { description: "a".repeat(2000) })] };
    expect(readCombos(data, ["X"], 1).combos[0]!.steps!.length).toBeLessThanOrEqual(700);
  });
});

describe("combosWith", () => {
  test("asks Spellbook by card, most popular first", async () => {
    const fetchImpl = jest.fn(() => Promise.resolve(jsonResponse({ count: 1, results: [variant("1", ["Sol Ring", "X"])] })));
    const result = await combosWith(["Sol Ring"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toMatchObject({ status: "ok", total: 1 });
    const url = new URL(String((fetchImpl.mock.calls[0] as unknown[])[0]));
    expect(url.origin).toBe("https://backend.commanderspellbook.com");
    expect(url.searchParams.get("q")).toBe('card:"Sol Ring"');
    expect(url.searchParams.get("ordering")).toBe("-popularity");
  });

  test("falls back to a plain name search if card: is refused", async () => {
    const fetchImpl = jest.fn<Promise<Response>, [input: RequestInfo | URL, init?: RequestInit]>()
      .mockResolvedValueOnce(jsonResponse({}, 400))
      .mockResolvedValueOnce(jsonResponse({ count: 0, results: [] }));
    const result = await combosWith(["Sol Ring"], { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetchImpl.mock.calls[1]?.[0])).searchParams.get("q")).toBe('"Sol Ring"');
    expect(result).toMatchObject({ status: "ok", combos: [] });
  });

  test("says so when Spellbook is down, and asks again next time", async () => {
    const fetchImpl = jest.fn(() => Promise.resolve(jsonResponse({}, 503)));
    const first = await combosWith(["Sol Ring"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(first.status).toBe("unavailable");
    expect(first.searchUrl).toContain("commanderspellbook.com/search/");
    await combosWith(["Sol Ring"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("remembers an answer", async () => {
    const fetchImpl = jest.fn(() => Promise.resolve(jsonResponse({ count: 0, results: [] })));
    await combosWith(["Sol Ring"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    await combosWith(["Sol Ring"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
