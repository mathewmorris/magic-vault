// A stand-in for Commander Spellbook, so the look check doesn't go red when
// it's down. Loaded into the local server by look-check.yml:
//
//   NODE_OPTIONS="--import ./e2e/look-check/stand-ins.mjs" npm run start
//
// EDHREC needs none: previews, and CI's fake ones, get made-up picks from the
// app itself (src/server/edhrec/standIn.ts). If something here asks EDHREC
// anyway it's refused, so the picks go missing and deck-combos.spec.ts fails.
//
// The answers are TEST DATA in the site's own shape. Every other request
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

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "backend.commanderspellbook.com") return Response.json(findMyCombos(init.body));
  if (url.hostname.endsWith("edhrec.com")) {
    console.error(`Something asked the real EDHREC: ${url.href}`);
    return new Response("Not from a test", { status: 403 });
  }
  if (url.hostname === "cards.scryfall.io") {
    return realFetch(input, { ...init, headers: { "User-Agent": "magic-vault-ci/1.0", Accept: "image/*" } });
  }
  return realFetch(input, init);
};
