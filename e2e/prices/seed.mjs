// Seeds the e2e database for e2e/prices.spec.ts: the cards in Casey's
// "Trade binder" (src/server/previewLogin/testUsers.ts) plus a few more
// Lightning Bolt printings, with their prices, from e2e/prices/cards.json
// (copied from Scryfall in Nov 2026, so the test doesn't hang on Scryfall).
// Then ten days of made-up price history for each card, ending yesterday
// (TEST DATA, not real prices), so the card page has a chart to draw.
// Used by the "Link previews" CI job.
//
//   node e2e/prices/seed.mjs

import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const HISTORY_DAYS = 10;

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

const cents = (text) => (typeof text === "string" && /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null);

const fixture = JSON.parse(readFileSync(new URL("./cards.json", import.meta.url), "utf8"));
const cards = new Map(fixture.map((card) => [card.id, card]));

const prisma = new PrismaClient();
await prisma.card.createMany({ data: [...cards.values()].map(toRow), skipDuplicates: true });
for (const card of cards.values()) {
  await prisma.cardPrice.upsert({
    where: { cardId: card.id },
    create: { cardId: card.id, prices: card.prices ?? {} },
    update: { prices: card.prices ?? {} },
  });
}

// Made-up history: each finish drifts to its current price over the last
// HISTORY_DAYS days, ending yesterday. Today's point comes from the live price.
const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const history = [];
for (const card of cards.values()) {
  const now = {
    usd: cents(card.prices?.usd),
    usdFoil: cents(card.prices?.usd_foil),
    usdEtched: cents(card.prices?.usd_etched),
  };
  if (now.usd === null && now.usdFoil === null && now.usdEtched === null) continue;
  for (let back = HISTORY_DAYS; back >= 1; back--) {
    const factor = 1 - back * 0.02 + (back % 3 === 0 ? 0.03 : 0);
    const at = (value) => (value === null ? null : Math.max(1, Math.round(value * factor)));
    history.push({
      cardId: card.id,
      day: new Date(today.getTime() - back * 86_400_000),
      usd: at(now.usd),
      usdFoil: at(now.usdFoil),
      usdEtched: at(now.usdEtched),
    });
  }
}
await prisma.cardPriceHistory.createMany({ data: history, skipDuplicates: true });
await prisma.$disconnect();
console.log(`Seeded ${cards.size} cards with prices and ${history.length} test price history rows.`);
