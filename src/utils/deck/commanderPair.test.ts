import { canShareCommandZone, commanderRefusal, type CommanderCard } from "./commanderPair";

const creature = (name: string, oracle_text: string | null, type_line = "Legendary Creature — Human"): CommanderCard => ({
  name,
  type_line,
  oracle_text,
});

const REMINDER = "(You can have two commanders if both have partner.)";
const muldrotha = creature("Muldrotha, the Gravetide", "During each of your turns, you may play a land.");
const thrasios = creature("Thrasios, Triton Hero", `{4}: Scry 1.\nPartner ${REMINDER}`);
const tymna = creature("Tymna the Weaver", `Lifelink\nPartner ${REMINDER}`);
const pir = creature("Pir, Imaginative Rascal", "Partner with Toothy, Imaginary Friend (When this creature enters, target player may put Toothy into their hand from their library, then shuffle.)");
const toothy = creature("Toothy, Imaginary Friend", "Partner with Pir, Imaginative Rascal (When this creature enters, ...)");
const brallin = creature("Brallin, Skyshark Rider", "Partner with Shabraz, the Skyshark (When this creature enters, ...)");
const will = creature("Will the Wise", "Friends forever (You can have two commanders if both have friends forever.)");
const eleven = creature("Eleven, the Mage", "Partner—Friends forever (You can have two commanders if both have this ability.)");
const survivor = creature("Made-up Survivor", "Partner—Survivors (You can have two commanders if both have this ability.)");
const jaheira = creature("Jaheira, Friend of the Forest", "Tokens you control have \"{T}: Add {G}.\"\nChoose a Background (You can have a Background as a second commander.)");
const background = creature("Raised by Giants", "Commander creatures you own have base power and toughness 10/10.", "Legendary Enchantment — Background");
const doctor = creature("The Tenth Doctor", "Allons-y!", "Legendary Creature — Time Lord Doctor");
const companion = creature("Rose Tyler", "Doctor’s companion (You can have two commanders if the other is the Doctor.)");

describe("canShareCommandZone", () => {
  test.each([
    ["two cards with Partner", thrasios, tymna],
    ["a Partner with pair", pir, toothy],
    ["Friends forever, in its old and new wording", will, eleven],
    ["a commander and a Background", jaheira, background],
    ["a Doctor and a Doctor's companion", doctor, companion],
  ])("allows %s, either way round", (_label, a, b) => {
    expect(canShareCommandZone(a, b)).toBe(true);
    expect(canShareCommandZone(b, a)).toBe(true);
  });

  test.each([
    ["two plain commanders", muldrotha, doctor],
    ["Partner and a card without it", thrasios, muldrotha],
    ["the wrong Partner with partner", pir, brallin],
    ["Partner and Partner with", thrasios, pir],
    ["two different kinds of Partner", survivor, eleven],
    ["Partner and a named kind", thrasios, survivor],
    ["two Backgrounds", background, { ...background, name: "Noble Heritage" }],
    ["a Background and a card that can't choose one", muldrotha, background],
    ["two Doctors", doctor, { ...doctor, name: "The Ninth Doctor" }],
    ["a companion and a Time Lord who isn't a Doctor", companion, creature("The Master", "", "Legendary Creature — Time Lord Rogue")],
    ["a companion and a Doctor who's something else too", companion, creature("X", "", "Legendary Creature — Human Time Lord Doctor")],
  ])("refuses %s", (_label, a, b) => {
    expect(canShareCommandZone(a, b)).toBe(false);
    expect(canShareCommandZone(b, a)).toBe(false);
  });

  test("a card that only talks about partner doesn't have it", () => {
    const talker = creature("Talker", "Each commander you own has partner.\nWhenever a creature with partner attacks, draw.");
    expect(canShareCommandZone(talker, tymna)).toBe(false);
  });

  test("reads a two-faced card's front, not its back", () => {
    const faced = (frontText: string, backText: string): CommanderCard => ({
      name: "Front // Back",
      type_line: null,
      oracle_text: null,
      card_faces: [
        { name: "Front", type_line: "Legendary Creature — Elf", oracle_text: frontText },
        { name: "Back", type_line: "Artifact", oracle_text: backText },
      ],
    });
    expect(canShareCommandZone(faced("Partner", ""), tymna)).toBe(true);
    expect(canShareCommandZone(faced("", "Partner"), tymna)).toBe(false);
  });

  test("can't say while a card's text is missing", () => {
    expect(canShareCommandZone(creature("New", null), tymna)).toBeNull();
  });
});

describe("commanderRefusal", () => {
  test("one commander always fits", () => {
    expect(commanderRefusal("commander", [], muldrotha)).toBeNull();
  });

  test("a legal pair fits, a third card doesn't", () => {
    expect(commanderRefusal("commander", [thrasios], tymna)).toBeNull();
    expect(commanderRefusal("commander", [thrasios, tymna], muldrotha)).toBe(
      "This deck already has two commanders, so Muldrotha, the Gravetide can't be one too",
    );
  });

  test("says why in plain words", () => {
    expect(commanderRefusal("commander", [muldrotha], thrasios)).toBe(
      "Muldrotha, the Gravetide is already the commander. A second one only works when the cards say they pair up, like Partner, and Muldrotha, the Gravetide and Thrasios, Triton Hero don't",
    );
    expect(commanderRefusal("commander", [pir], brallin)).toBe(
      "Pir, Imaginative Rascal and Brallin, Skyshark Rider can't be commanders together: Pir, Imaginative Rascal only partners with Toothy, Imaginary Friend",
    );
    expect(commanderRefusal("brawl", [thrasios], thrasios)).toBe(
      "Thrasios, Triton Hero is already the commander, and only one copy can be",
    );
  });

  test("leaves Oathbreaker and 60-card formats alone", () => {
    expect(commanderRefusal("oathbreaker", [muldrotha], thrasios)).toBeNull();
    expect(commanderRefusal("modern", [muldrotha], thrasios)).toBeNull();
  });
});
