// Seeds the e2e database with the cards the preview test users' collections
// name, with colors, artist and prices, so e2e/collections.spec.ts sees full
// collections (stats, color and rarity breakdowns, art tiles, values). Run
// before the first preview login, which builds those collections from
// whatever cards are in the database. Used by the "Collections" CI job.
//
//   node e2e/collections/seed-cards.mjs

import { PrismaClient } from "@prisma/client";

const headers = { "User-Agent": "magic-vault-ci/1.0", Accept: "application/json" };

// A set code picks a printing that comes in both non-foil and foil, which
// e2e/collections.spec.ts counts on. Without one, Scryfall picks.
const NAMES = [
  // Casey's Trade binder and Bulk commons.
  "Lightning Bolt|a25",
  "Counterspell",
  "Sol Ring|cmm",
  "Llanowar Elves|dom",
  "Swords to Plowshares",
  "Brainstorm",
  "Path to Exile",
  "Birds of Paradise",
  "Shock",
  "Opt|dom",
  "Giant Growth",
  "Grizzly Bears",
  // Casey's Foils.
  "Serra Angel",
  "Shivan Dragon",
  "Thoughtseize",
  "Teferi, Hero of Dominaria",
  // Dana's Deck staples.
  "Command Tower",
  "Arcane Signet",
  // Vic's Power.
  "Black Lotus",
  "Ancestral Recall",
  "Force of Will",
  "Ragavan, Nimble Pilferer",
  "The One Ring",
  // A double-faced card, for the deck page's flip (e2e/deck-card-views.spec.ts).
  "Delver of Secrets",
  // A Partner pair, for two commanders (e2e/deck-page.spec.ts).
  "Thrasios, Triton Hero",
  "Tymna the Weaver",
];

async function scryfall(url, tries = 5) {
  const response = await fetch(url, { headers });
  // Scryfall rate limits shared CI runners; wait and try again.
  if (response.status === 429 && tries > 1) {
    const wait = Number(response.headers.get("retry-after")) * 1000 || 2000;
    await new Promise((r) => setTimeout(r, wait));
    return scryfall(url, tries - 1);
  }
  if (!response.ok) throw new Error(`Scryfall ${response.status} for ${url}`);
  return response.json();
}

/** The printing from that set, or Scryfall's pick if the set doesn't have it. */
async function named(name, set) {
  const query = new URLSearchParams({ exact: name });
  if (!set) return scryfall(`https://api.scryfall.com/cards/named?${query}`);
  query.set("set", set);
  try {
    return await scryfall(`https://api.scryfall.com/cards/named?${query}`);
  } catch (err) {
    console.warn(`${name} not found in ${set}, using Scryfall's pick: ${err.message}`);
    await new Promise((r) => setTimeout(r, 250));
    return named(name);
  }
}

const toRow = (card) => ({
  id: card.id,
  name: card.name,
  scryfall_uri: card.scryfall_uri,
  image_status: card.image_status,
  image_uris: card.image_uris ?? undefined,
  card_faces: card.card_faces ?? undefined,
  layout: card.layout,
  oracle_id: card.oracle_id ?? null,
  mana_cost: card.mana_cost ?? null,
  cmc: card.cmc ?? null,
  type_line: card.type_line ?? null,
  oracle_text: card.oracle_text ?? null,
  colors: card.colors ?? undefined,
  color_identity: card.color_identity ?? undefined,
  artist: card.artist ?? null,
  set: card.set,
  set_name: card.set_name,
  collector_number: card.collector_number,
  rarity: card.rarity,
  released_at: card.released_at,
  lang: card.lang,
  legalities: card.legalities ?? undefined,
  finishes: card.finishes ?? undefined,
  purchase_uris: card.purchase_uris ?? undefined,
});

const cards = [];
for (const line of NAMES) {
  const [name, set] = line.split("|");
  cards.push(await named(name, set));
  await new Promise((r) => setTimeout(r, 250));
}

const prisma = new PrismaClient();
const { count } = await prisma.card.createMany({ data: cards.map(toRow), skipDuplicates: true });
const priced = await prisma.cardPrice.createMany({
  data: cards.filter((card) => card.prices).map((card) => ({ cardId: card.id, prices: card.prices })),
  skipDuplicates: true,
});
await prisma.$disconnect();
console.log(`Seeded ${count} cards (${priced.count} with prices): ${cards.map((c) => c.name).join(", ")}`);
