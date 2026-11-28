import { cardDescription } from "./cardDescription";

describe("cardDescription", () => {
  test("names the type and set", () => {
    expect(cardDescription({ name: "Goblin Grenade", type_line: "Sorcery", set_name: "Jumpstart 2022" })).toBe(
      "Goblin Grenade, Sorcery from Jumpstart 2022. Rules text, legality and printings.",
    );
  });

  test("leaves out what the card doesn't have yet", () => {
    expect(cardDescription({ name: "Goblin Grenade", type_line: "Sorcery", set_name: null })).toBe(
      "Goblin Grenade, Sorcery. Rules text, legality and printings.",
    );
    expect(cardDescription({ name: "Goblin Grenade", type_line: null, set_name: "Jumpstart 2022" })).toBe(
      "Goblin Grenade, from Jumpstart 2022. Rules text, legality and printings.",
    );
    expect(cardDescription({ name: "Goblin Grenade", type_line: null, set_name: null })).toBe(
      "Goblin Grenade. Rules text, legality and printings.",
    );
  });
});
