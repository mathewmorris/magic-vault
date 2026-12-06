import type { AskCardRow } from "./findCards";
import { answerQuestion, canBeCommander, introFor, toAskCard, type AskDeps } from "./answer";

function row(name: string, overrides: Partial<AskCardRow> = {}): AskCardRow {
  return {
    id: `id-${name}`,
    name,
    mana_cost: "{1}{R}",
    type_line: "Sorcery",
    oracle_text: `${name} text.`,
    card_faces: null,
    image_uris: { normal: `https://cards.scryfall.io/normal/${name}.jpg` },
    legalities: { commander: "legal", standard: "not_legal", modern: "legal", brawl: "legal" },
    oracle_id: `o-${name}`,
    ...overrides,
  } as AskCardRow;
}

function deps(rows: AskCardRow[], overrides: Partial<AskDeps> = {}): AskDeps & { [K in keyof AskDeps]: jest.Mock } {
  return {
    findCards: jest.fn(() => Promise.resolve(rows)),
    rulingsFor: jest.fn((card: AskCardRow) => Promise.resolve([
      { published_at: "2020-01-01", comment: `${card.name} old ruling.` },
      { published_at: "2023-01-01", comment: `${card.name} new ruling.` },
      { published_at: "2021-01-01", comment: `${card.name} works with ${rows.find((r) => r !== card)?.name ?? "nothing"}.` },
    ])),
    combosWith: jest.fn(() => Promise.resolve({ status: "ok" as const, combos: [], total: 0, searchUrl: "https://commanderspellbook.com/search/?q=x" })),
    synergyFor: jest.fn(() => Promise.resolve({ status: "none" as const, pageUrl: "https://edhrec.com/cards/x", asCommander: false })),
    ...overrides,
  } as AskDeps & { [K in keyof AskDeps]: jest.Mock };
}

describe("toAskCard", () => {
  test("keeps only Scryfall images and the listed formats plus asked ones", () => {
    const card = toAskCard(row("Bolt"), ["brawl"]);
    expect(card.image).toBe("https://cards.scryfall.io/normal/Bolt.jpg");
    expect(card.legal).toEqual([
      { format: "commander", status: "legal" },
      { format: "standard", status: "not_legal" },
      { format: "modern", status: "legal" },
      { format: "brawl", status: "legal" },
    ]);
    expect(toAskCard(row("Bad", { image_uris: { normal: "https://evil.example/x.jpg" } } as Partial<AskCardRow>)).image).toBeNull();
  });

  test("two-faced cards read their faces", () => {
    const card = toAskCard(
      row("Delver of Secrets // Insectile Aberration", {
        mana_cost: null,
        oracle_text: null,
        image_uris: null,
        card_faces: [
          { name: "Delver of Secrets", mana_cost: "{U}", oracle_text: "Look at the top card.", image_uris: { normal: "https://cards.scryfall.io/normal/front.jpg" } },
          { name: "Insectile Aberration", mana_cost: "", oracle_text: "Flying" },
        ],
      } as Partial<AskCardRow>),
    );
    expect(card.manaCost).toBe("{U}");
    expect(card.text).toBe("Delver of Secrets: Look at the top card.\n\nInsectile Aberration: Flying");
    expect(card.image).toBe("https://cards.scryfall.io/normal/front.jpg");
  });
});

describe("canBeCommander", () => {
  test("legendary creatures and cards that say so", () => {
    expect(canBeCommander(row("Krenko", { type_line: "Legendary Creature — Goblin Warrior" }))).toBe(true);
    expect(canBeCommander(row("Teferi", { type_line: "Legendary Planeswalker — Teferi", oracle_text: "Teferi can be your commander." }))).toBe(true);
    expect(canBeCommander(row("Bolt"))).toBe(false);
  });
});

describe("introFor", () => {
  test("no card found, bug or not", () => {
    expect(introFor([], [], true)).toMatch(/report/);
    expect(introFor([], [], false)).toMatch(/\[\[Sol Ring\]\]/);
  });

  test("names the cards", () => {
    expect(introFor(["combos"], ["A", "B", "C"], false)).toBe("Here's what Commander Spellbook has on combos with A, B and C.");
    expect(introFor(["synergy"], ["A"], false)).toBe("EDHREC's picks for what goes with A.");
  });
});

describe("answerQuestion", () => {
  test("a plain card question: the card and its two newest rulings, nothing fetched", async () => {
    const d = deps([row("Goblin Grenade")]);
    const answer = await answerQuestion("What does Goblin Grenade do?", d);
    expect(answer.intro).toBe("Here's Goblin Grenade.");
    expect(answer.cards.map((c) => c.name)).toEqual(["Goblin Grenade"]);
    expect(answer.rulings?.items.map((r) => r.date)).toEqual(["2023-01-01", "2021-01-01"]);
    expect(answer.rulings?.total).toBe(3);
    expect(d.combosWith).not.toHaveBeenCalled();
    expect(d.synergyFor).not.toHaveBeenCalled();
    expect(answer.suggestReport).toBe(false);
  });

  test("two cards: rulings naming the other card first, and combos between them", async () => {
    const d = deps([row("Thassa's Oracle"), row("Demonic Consultation")]);
    const answer = await answerQuestion("Thassa's Oracle and Demonic Consultation?", d);
    expect(answer.rulings?.items[0]?.text).toMatch(/works with/);
    expect(answer.rulings?.items).toHaveLength(3);
    expect(d.combosWith).toHaveBeenCalledWith(["Thassa's Oracle", "Demonic Consultation"]);
    expect(answer.combos).toMatchObject({ status: "ok", cards: ["Thassa's Oracle", "Demonic Consultation"] });
  });

  test("combo questions skip rulings", async () => {
    const d = deps([row("Sol Ring")]);
    const answer = await answerQuestion("What combos with Sol Ring?", d);
    expect(d.rulingsFor).not.toHaveBeenCalled();
    expect(answer.rulings).toBeNull();
    expect(answer.combos?.cards).toEqual(["Sol Ring"]);
  });

  test("synergy asks EDHREC, as a commander when it can be one", async () => {
    const d = deps([row("Krenko, Mob Boss", { type_line: "Legendary Creature — Goblin Warrior" })]);
    const answer = await answerQuestion("What goes well with Krenko, Mob Boss?", d);
    expect(d.synergyFor).toHaveBeenCalledWith("Krenko, Mob Boss", { asCommander: true });
    expect(answer.synergy).toMatchObject({ status: "none", card: "Krenko, Mob Boss" });
  });

  test("legality questions focus the formats asked about", async () => {
    const answer = await answerQuestion("Is Goblin Grenade legal in brawl?", deps([row("Goblin Grenade")]));
    expect(answer.legalityFocus).toEqual(["brawl"]);
    expect(answer.cards[0]?.legal.map((l) => l.format)).toContain("brawl");
    const listed = await answerQuestion("Is Goblin Grenade banned?", deps([row("Goblin Grenade")]));
    expect(listed.legalityFocus).toContain("commander");
  });

  test("a source failing doesn't sink the answer", async () => {
    const d = deps([row("A"), row("B")], {
      rulingsFor: jest.fn(() => Promise.reject(new Error("db"))),
      combosWith: jest.fn(() => Promise.reject(new Error("down"))),
    });
    const answer = await answerQuestion("A and B", d);
    expect(answer.cards).toHaveLength(2);
    expect(answer.rulings).toBeNull();
    expect(answer.combos).toBeNull();
  });

  test("no card and it sounds like a bug: offers a report", async () => {
    const answer = await answerQuestion("the scan button doesn't work", deps([]));
    expect(answer.cards).toEqual([]);
    expect(answer.suggestReport).toBe(true);
  });
});
