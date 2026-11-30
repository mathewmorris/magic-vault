// Seeds the e2e database with a few cards for e2e/link-preview.spec.ts:
// a normal card and a double-faced card (no top-level image, long name).
// Used by the "Link previews" CI job. Pass card ids to seed those instead
// (the "Rulings" CI job does).
//
//   node e2e/link-preview/seed-cards.mjs [card id ...]

import { PrismaClient } from "@prisma/client";

const headers = { "User-Agent": "magic-vault-ci/1.0", Accept: "application/json" };

// Exact printings; e2e/link-preview.spec.ts links to the same ids.
const DEFAULT_IDS = [
  // Goblin Grenade, Jumpstart 2022 (the card that started this).
  "c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c",
  // Delver of Secrets // Insectile Aberration, Innistrad Remastered.
  "6904ea20-e504-47da-95a0-08739fdde260",
];

async function scryfall(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`Scryfall ${response.status} for ${url}`);
  return response.json();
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
  set: card.set,
  set_name: card.set_name,
  collector_number: card.collector_number,
  rarity: card.rarity,
  released_at: card.released_at,
  lang: card.lang,
  legalities: card.legalities ?? undefined,
  finishes: card.finishes ?? undefined,
});

const IDS = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT_IDS;

const cards = [];
for (const id of IDS) {
  cards.push(await scryfall(`https://api.scryfall.com/cards/${id}`));
  await new Promise((r) => setTimeout(r, 120));
}

const prisma = new PrismaClient();
const { count } = await prisma.card.createMany({ data: cards.map(toRow), skipDuplicates: true });
await prisma.$disconnect();
console.log(`Seeded ${count} cards: ${cards.map((c) => `${c.name} (${c.id})`).join(", ")}`);
