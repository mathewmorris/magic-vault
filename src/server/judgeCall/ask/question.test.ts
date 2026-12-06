import {
  comboQuestionFor,
  bracketedNames,
  formatsIn,
  intentsOf,
  keywordsOf,
  matchKey,
  namesInQuestion,
  normalize,
  rankRulings,
  soundsLikeABug,
} from "./question";

describe("normalize", () => {
  test("lowercases, drops apostrophes and accents, pads with spaces", () => {
    expect(normalize("Thassa’s Oracle, Lim-Dûl!")).toBe(" thassas oracle lim dul ");
  });

  test("turns Æ into ae", () => {
    expect(normalize("Æther Vial")).toBe(" aether vial ");
  });
});

describe("bracketedNames", () => {
  test("reads [[Card Name]] tags once each", () => {
    expect(bracketedNames("Is [[Sol Ring]] better than [[ Mana Crypt ]]? [[Sol Ring]]")).toEqual([
      "Sol Ring",
      "Mana Crypt",
    ]);
  });
});

describe("intentsOf", () => {
  test.each([
    ["What combos with Thassa's Oracle?", ["combos"]],
    ["Is there an infinite with this?", ["combos"]],
    ["What goes well with Atraxa?", ["synergy"]],
    ["What should I play with Krenko?", ["synergy"]],
    ["Is Mana Crypt banned in commander?", ["legality"]],
    ["How does Rhystic Study work?", ["rules"]],
    ["Can I counter a triggered ability?", ["rules"]],
  ])("%s", (question, intents) => {
    expect(intentsOf(question)).toEqual(intents);
  });

  test("a card name alone asks for nothing in particular", () => {
    expect(intentsOf("Sol Ring")).toEqual([]);
  });
});

describe("soundsLikeABug", () => {
  test.each([
    ["The scan button doesn't work", true],
    ["deck page won't load", true],
    ["what does Sol Ring do", false],
  ])("%s", (question, bug) => {
    expect(soundsLikeABug(question)).toBe(bug);
  });
});

describe("formatsIn", () => {
  test("finds named formats, with EDH as commander", () => {
    expect(formatsIn("Is it legal in EDH or Modern?")).toEqual(["commander", "modern"]);
  });
});

describe("matchKey", () => {
  test("uses the front face of a two-faced name", () => {
    expect(matchKey("Delver of Secrets // Insectile Aberration")).toBe(" delver of secrets ");
  });
});

describe("namesInQuestion", () => {
  test("finds whole names, in question order, without apostrophes", () => {
    const names = ["Demonic Consultation", "Thassa's Oracle", "Oracle"];
    expect(namesInQuestion("Does Thassas Oracle work with demonic consultation?", names)).toEqual([
      "Thassa's Oracle",
      "Demonic Consultation",
    ]);
  });

  test("the longer name wins where two overlap", () => {
    expect(namesInQuestion("Is Lightning Bolt good?", ["Lightning Bolt", "Lightning"])).toEqual(["Lightning Bolt"]);
  });

  test("one-word names only count capitalised or bracketed", () => {
    const names = ["Turn // Burn", "Opt"];
    expect(namesInQuestion("can I turn this sideways and opt out", names)).toEqual([]);
    expect(namesInQuestion("Is Opt good in [[turn]] decks?", names)).toEqual(["Opt", "Turn // Burn"]);
  });

  test("doesn't match inside other words", () => {
    expect(namesInQuestion("Is Fireball fun?", ["Fire // Ice"])).toEqual([]);
  });

  test("keeps to the limit", () => {
    expect(namesInQuestion("Sol Ring Mana Crypt Mana Vault", ["Sol Ring", "Mana Crypt", "Mana Vault"], 2)).toEqual([
      "Sol Ring",
      "Mana Crypt",
    ]);
  });

  test("two names side by side are both found", () => {
    expect(namesInQuestion("Sol Ring Mana Crypt", ["Sol Ring", "Mana Crypt"])).toEqual(["Sol Ring", "Mana Crypt"]);
  });
});

describe("keywordsOf", () => {
  test("keeps the question's own long words, not filler or card names", () => {
    expect(keywordsOf("Does Rhystic Study trigger when the opponent copies a spell?", ["Rhystic Study"])).toEqual([
      "trigger",
      "opponent",
      "copies",
      "spell",
    ]);
  });
});

describe("rankRulings", () => {
  test("a ruling naming the other card comes first, then word matches, then newest", () => {
    const rulings = [
      { card: "A", date: "2020-01-01", text: "Old note." },
      { card: "A", date: "2021-01-01", text: "If you copy it, the copy triggers." },
      { card: "A", date: "2019-01-01", text: "This works with Card B in play." },
      { card: "A", date: "2022-01-01", text: "Newest note." },
    ];
    const ranked = rankRulings(rulings, { keywords: ["copy"], otherNames: () => ["Card B"] });
    expect(ranked.map((r) => r.date)).toEqual(["2019-01-01", "2021-01-01", "2022-01-01", "2020-01-01"]);
  });
});

describe("comboQuestionFor", () => {
  it("asks for combos with the tapped card, bracketed so the name is found", () => {
    // Arrange
    const name = "Demonic Consultation";

    // Act
    const question = comboQuestionFor(name);

    // Assert
    expect(bracketedNames(question)).toEqual(["Demonic Consultation"]);
    expect(intentsOf(question)).toEqual(["combos"]);
    expect(soundsLikeABug(question)).toBe(false);
  });

  it("keeps a split card's full name", () => {
    expect(bracketedNames(comboQuestionFor("Fire // Ice"))).toEqual(["Fire // Ice"]);
  });
});
