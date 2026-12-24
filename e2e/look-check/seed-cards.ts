// Fills the look check's local database with the cards a preview would have:
// everything the test users' collections and decks name
// (src/server/previewLogin/testUsers.ts), plus the cards the specs search for
// and add. Run before the first test-user sign-in, which builds their decks
// from whatever cards are in the database. Used by look-check.yml.
//
//   npx ts-node --transpile-only --compiler-options '{"module":"CommonJS"}' e2e/look-check/seed-cards.ts

import { PrismaClient } from "@prisma/client";

import { TEST_USERS } from "../../src/server/previewLogin/testUsers";
import { isStorableCard, toCardRow, toPriceRow } from "../../src/server/scryfall/cacheCards";
import { type ScryfallCard } from "../../src/server/scryfall/client";

/** Cards the specs look for by name. */
const SPEC_CARDS = [
  // Searches for "goblin" (look-check.spec.ts, iphone.spec.ts).
  "Goblin Grenade",
  "Goblin Guide",
  "Goblin Matron",
  "Goblin Piledriver",
  // What typing "Sivan" finds: a name spelled a bit off (add-panel-keyboard.spec.ts).
  "Shivan Sand-Mage",
  // The combos panel (deck-combos.spec.ts, stand-ins.mjs and src/server/edhrec/standIn.ts).
  "Yuriko, the Tiger's Shadow",
  "Thassa's Oracle",
  "Demonic Consultation",
  "Tainted Pact",
  "Ghostly Flicker",
  "Kaya's Ghostform",
  "Seal of Primordium",
  "Animate Dead",
];

/** Cards the specs need more than one printing of. */
const REPRINTED = [
  "Serra Angel",
  "Shivan Dragon",
  "Craw Wurm",
  "Air Elemental",
  "Hill Giant",
  "Giant Growth",
  "Llanowar Elves",
  "Dark Ritual",
  "Counterspell",
  "Shock",
  "Lightning Bolt",
  "Opt",
];
const PRINTINGS_EACH = 6;

/**
 * Exact printings: the Lightning Bolt the specs import, and a Sol Ring that
 * comes in both non-foil and foil, which look-check.spec.ts switches between.
 * No other printing of a name in here is picked by default.
 */
const PRINTINGS = [
  { name: "Lightning Bolt", set: "a25" },
  { name: "Sol Ring", set: "cmm" },
];

const API = "https://api.scryfall.com";
const headers = { "User-Agent": "magic-vault-ci/1.0", Accept: "application/json", "Content-Type": "application/json" };
/** Scryfall allows two of these a second. */
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function scryfall<T>(path: string, init: RequestInit = {}, tries = 5): Promise<T> {
  await pause(600);
  const response = await fetch(`${API}${path}`, { ...init, headers });
  // Scryfall rate limits shared CI runners; wait and try again.
  if ((response.status === 429 || response.status >= 500) && tries > 1) {
    await pause(Number(response.headers.get("retry-after")) * 1000 || 5000);
    return scryfall(path, init, tries - 1);
  }
  if (!response.ok) throw new Error(`Scryfall ${response.status} for ${path}`);
  return (await response.json()) as T;
}

type Identifier = { name: string; set?: string };

async function main() {
  const names = new Set([
    ...TEST_USERS.flatMap((user) => [...user.collections, ...user.decks].flatMap((list) => list.cards.map((c) => c.name))),
    ...SPEC_CARDS,
  ]);
  // Scryfall finds a double-faced card by its front face.
  const wanted: Identifier[] = [...names].map(
    (name) => PRINTINGS.find((printing) => printing.name === name) ?? { name: name.split(" // ")[0]! },
  );

  const cards: ScryfallCard[] = [];
  for (let i = 0; i < wanted.length; i += 75) {
    const page = await scryfall<{ data: ScryfallCard[]; not_found: unknown[] }>("/cards/collection", {
      method: "POST",
      body: JSON.stringify({ identifiers: wanted.slice(i, i + 75) }),
    });
    if (page.not_found.length > 0) throw new Error(`Scryfall doesn't know ${JSON.stringify(page.not_found)}`);
    cards.push(...page.data);
  }
  for (const name of REPRINTED) {
    const query = new URLSearchParams({ q: `!"${name}" lang:en game:paper`, unique: "prints", order: "released" });
    const { data } = await scryfall<{ data: ScryfallCard[] }>(`/cards/search?${query.toString()}`);
    cards.push(...data.slice(0, PRINTINGS_EACH));
  }

  const storable = [...new Map(cards.filter(isStorableCard).map((card) => [card.id, card])).values()];
  const prisma = new PrismaClient();
  try {
    await prisma.card.createMany({ data: storable.map(toCardRow), skipDuplicates: true });
    await prisma.cardPrice.createMany({ data: storable.map(toPriceRow), skipDuplicates: true });
  } finally {
    await prisma.$disconnect();
  }
  console.log(`Seeded ${storable.length} printings for ${names.size} card names.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
