/**
 * CI check for the homelab image (compose.homelab.yaml), run inside the app
 * container so it can use its Prisma client:
 *
 *   node e2e/homelab/check.mjs add-cards   # three real cards from Scryfall
 *   node e2e/homelab/check.mjs match       # after the indexer ran
 *
 * `match` checks that the scanner is on, that every card picture got an
 * embedding, and that matching each stored embedding through the app's own
 * scan.match API finds that same card and face first.
 */
import prismaPkg from "@prisma/client";

const { PrismaClient } = prismaPkg;
const prisma = new PrismaClient();
const APP = process.env.APP_URL ?? "http://localhost:3000";

// One plain card, one double-faced card (a picture per face), one more plain.
const CARDS = ["Llanowar Elves", "Delver of Secrets", "Elvish Mystic"];
const EXPECTED_IMAGES = 4;

const scryfallHeaders = {
  "User-Agent": "MagicVault/1.0 (+https://github.com/mathewmorris/magic-vault)",
  Accept: "application/json",
};

async function addCards() {
  for (const name of CARDS) {
    const res = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`, {
      headers: scryfallHeaders,
    });
    if (!res.ok) throw new Error(`Scryfall ${res.status} for ${name}`);
    const card = await res.json();
    const data = {
      id: card.id,
      name: card.name,
      scryfall_uri: card.scryfall_uri,
      image_status: card.image_status,
      layout: card.layout,
      image_uris: card.image_uris ?? undefined,
      card_faces: card.card_faces ?? undefined,
      set: card.set,
      collector_number: card.collector_number,
    };
    await prisma.card.upsert({ where: { id: card.id }, create: data, update: data });
    console.log(`added ${card.name} (${card.set} #${card.collector_number}, ${card.layout})`);
    await new Promise((r) => setTimeout(r, 150)); // Scryfall asks for a gap between requests
  }
}

async function trpc(path, input) {
  const query = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`;
  const res = await fetch(`${APP}/api/trpc/${path}${query}`);
  const body = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status}: ${JSON.stringify(body).slice(0, 500)}`);
  return body.result.data.json;
}

async function match() {
  const page = await fetch(`${APP}/scan`);
  if (!page.ok) throw new Error(`/scan returned ${page.status}`);

  const status = await trpc("scan.status");
  console.log(`scan.status: ${JSON.stringify(status)}`);
  if (!status.enabled) throw new Error("The AI scanner is off in the homelab build");
  if (status.indexed !== EXPECTED_IMAGES) {
    throw new Error(`Expected ${EXPECTED_IMAGES} indexed pictures, found ${status.indexed}`);
  }

  const rows = await prisma.$queryRawUnsafe(
    `SELECT "cardId", face, embedding::text AS v FROM "CardEmbedding" WHERE "modelId" = $1 ORDER BY "cardId", face`,
    status.modelId,
  );
  for (const row of rows) {
    const embedding = JSON.parse(row.v).map(Number);
    const result = await trpc("scan.match", { embedding, modelId: status.modelId, limit: 3 });
    const top = result.matches[0];
    if (!top || top.card.id !== row.cardId || top.face !== row.face) {
      throw new Error(`${row.cardId} face ${row.face} matched ${top ? `${top.card.id} face ${top.face}` : "nothing"}`);
    }
    console.log(`${top.card.name} face ${row.face}: matched itself, similarity ${top.similarity.toFixed(3)}`);
  }
}

const step = process.argv[2];
try {
  if (step === "add-cards") await addCards();
  else if (step === "match") await match();
  else throw new Error("Usage: node e2e/homelab/check.mjs add-cards|match");
} finally {
  await prisma.$disconnect();
}
