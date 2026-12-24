import { clearAskCache } from "./fetchJson";
import { edhrecSlug, readSynergy, synergyFor } from "./edhrec";

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response;
}

const page = (lists: unknown[]) => ({ container: { json_dict: { cardlists: lists } } });

beforeEach(() => clearAskCache());

describe("edhrecSlug", () => {
  test.each([
    ["Atraxa, Praetors' Voice", "atraxa-praetors-voice"],
    ["Thassa's Oracle", "thassas-oracle"],
    ["Delver of Secrets // Insectile Aberration", "delver-of-secrets"],
    ["Lim-Dûl the Necromancer", "lim-dul-the-necromancer"],
    ["Æther Vial", "aether-vial"],
  ])("%s", (name, slug) => {
    expect(edhrecSlug(name)).toBe(slug);
  });
});

describe("readSynergy", () => {
  test("high synergy first, then top commanders, without the card itself", () => {
    const data = page([
      { header: "Top Cards", tag: "topcards", cardviews: [{ name: "Sol Ring" }] },
      { header: "Top Commanders", tag: "topcommanders", cardviews: [{ name: "Krenko, Mob Boss", sanitized: "krenko-mob-boss" }] },
      {
        header: "High Synergy Cards",
        tag: "highsynergycards",
        cardviews: [
          { name: "Goblin Chieftain", sanitized: "goblin-chieftain", synergy: 0.4, num_decks: 30, potential_decks: 100 },
          { name: "Krenko, Mob Boss" },
          { name: "" },
        ],
      },
    ]);
    expect(readSynergy(data, { exclude: ["Krenko, Mob Boss"] })).toEqual([
      {
        label: "Plays well with",
        cards: [{ name: "Goblin Chieftain", url: "https://edhrec.com/cards/goblin-chieftain", lift: 0.4, inclusion: 30 }],
      },
    ]);
  });

  test("high lift works too, and junk reads as nothing", () => {
    expect(readSynergy(page([{ header: "High Lift Cards", cardviews: [{ name: "X" }] }]))[0]!.cards[0]!.name).toBe("X");
    expect(readSynergy(null)).toEqual([]);
    expect(readSynergy({ container: {} })).toEqual([]);
  });
});

describe("synergyFor", () => {
  test("reads a commander's page", async () => {
    const fetchImpl = jest.fn(() =>
      Promise.resolve(jsonResponse(page([{ header: "High Synergy Cards", cardviews: [{ name: "Goblin Chieftain" }] }]))),
    );
    const result = await synergyFor("Krenko, Mob Boss", { asCommander: true, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toBe("https://json.edhrec.com/pages/commanders/krenko-mob-boss.json");
    expect(result).toMatchObject({ status: "ok", asCommander: true, pageUrl: "https://edhrec.com/commanders/krenko-mob-boss" });
  });

  test("the stand-in answers made-up picks and never asks EDHREC", async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const leader = await synergyFor("Krenko, Mob Boss", { asCommander: true, standIn: true, fetchImpl });
    expect(leader).toMatchObject({ status: "ok", asCommander: true, testData: true });
    const card = await synergyFor("Sol Ring", { asCommander: false, standIn: true, fetchImpl });
    expect(card).toMatchObject({ status: "ok", asCommander: false, testData: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("falls back to the card page when there's no commander page", async () => {
    const fetchImpl = jest.fn<Promise<Response>, [input: RequestInfo | URL, init?: RequestInit]>()
      .mockResolvedValueOnce(jsonResponse({}, 404))
      .mockResolvedValueOnce(jsonResponse(page([{ header: "High Lift Cards", cardviews: [{ name: "Y" }] }])));
    const result = await synergyFor("Some Legend", { asCommander: true, fetchImpl });
    expect(String(fetchImpl.mock.calls[1]?.[0])).toBe("https://json.edhrec.com/pages/cards/some-legend.json");
    expect(result).toMatchObject({ status: "ok", asCommander: false });
  });

  test("a missing card page is none, an outage is unavailable", async () => {
    const missing = jest.fn(() => Promise.resolve(jsonResponse({}, 404)));
    expect((await synergyFor("Nope", { asCommander: false, fetchImpl: missing as unknown as typeof fetch })).status).toBe("none");
    const down = jest.fn(() => Promise.reject(new Error("offline")));
    expect((await synergyFor("Other", { asCommander: false, fetchImpl: down as unknown as typeof fetch })).status).toBe(
      "unavailable",
    );
  });
});
