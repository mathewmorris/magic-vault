// Stand-ins for Commander Spellbook and EDHREC, so the look check doesn't go
// red when one of them is down or turns our servers away (EDHREC answered 403
// to previews on Dec 23). Loaded into the local server by look-check.yml:
//
//   NODE_OPTIONS="--import ./e2e/look-check/stand-ins.mjs" npm run start
//
// The answers are TEST DATA in the two sites' own shapes. Every other request
// goes out as usual, except that card pictures the server resizes itself (on
// Vercel, Vercel does it) are asked for with a proper User-Agent, since
// Scryfall answers 400 to Node's own.

const COMBOS = [
  ["Thassa's Oracle", "Demonic Consultation"],
  ["Thassa's Oracle", "Tainted Pact"],
  ["Eternal Witness", "Mulldrifter"],
  ["Eternal Witness", "Ghostly Flicker"],
].map((cards, i) => ({
  id: `test-${i + 1}`,
  uses: cards.map((name) => ({ card: { name } })),
  requires: [],
  produces: [{ feature: { name: "Test combo" } }],
  description: "Test data from e2e/look-check/stand-ins.mjs.",
  popularity: 100 - i,
  bracketTag: null,
  legalities: { commander: true },
}));

const PICKS = ["Kaya's Ghostform", "Seal of Primordium", "Animate Dead"];

/** Commander Spellbook's find-my-combos: whole combos, and ones a card short. */
function findMyCombos(body) {
  const { commanders = [], main = [] } = JSON.parse(body);
  const deck = new Set([...commanders, ...main].map(({ card }) => card));
  const missing = (combo) => combo.uses.filter(({ card }) => !deck.has(card.name)).length;
  return {
    next: null,
    results: {
      included: COMBOS.filter((combo) => missing(combo) === 0),
      almostIncluded: COMBOS.filter((combo) => missing(combo) === 1),
    },
  };
}

/** A commander's EDHREC page. */
const commanderPage = () => ({
  container: {
    json_dict: {
      cardlists: [
        {
          tag: "highsynergycards",
          header: "High Synergy Cards",
          cardviews: PICKS.map((name, i) => ({ name, synergy: 0.5 - i / 10, num_decks: 70 - i, potential_decks: 100 })),
        },
      ],
    },
  },
});

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "backend.commanderspellbook.com") return Response.json(findMyCombos(init.body));
  if (url.hostname === "json.edhrec.com") return Response.json(commanderPage());
  if (url.hostname === "cards.scryfall.io") {
    return realFetch(input, { ...init, headers: { "User-Agent": "magic-vault-ci/1.0", Accept: "image/*" } });
  }
  return realFetch(input, init);
};
