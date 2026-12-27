import { Prisma, type PrismaClient } from "@prisma/client";

type CardLine = { name: string; count: number; finish?: "foil" | "nonfoil" };
type DeckLine = { name: string; count: number; board?: "main" | "side" | "commander" };
type TestDeck = {
  name: string;
  format: string;
  description?: string;
  cards: DeckLine[];
  /**
   * Added after the test users first went out. An existing test user who has
   * no deck by this name (deleted ones count) gets it on their next sign-in.
   */
  topUp?: true;
};

export type TestUser = {
  id: string;
  name: string;
  email: string;
  blurb: string;
  collections: { name: string; cards: CardLine[] }[];
  decks: TestDeck[];
  achievements: string[];
};

const card = (name: string, count = 1, finish?: "foil" | "nonfoil"): CardLine => ({ name, count, finish });
const deckCard = (name: string, count = 1, board?: "main" | "side" | "commander"): DeckLine => ({
  name,
  count,
  board,
});

/** A full, legal 100-card Commander deck, with a few double-faced cards to flip. */
const MULDROTHA_100: DeckLine[] = [
  deckCard("Muldrotha, the Gravetide", 1, "commander"),
  deckCard("Sol Ring"),
  deckCard("Arcane Signet"),
  deckCard("Cultivate"),
  deckCard("Kodama's Reach"),
  deckCard("Rampant Growth"),
  deckCard("Farseek"),
  deckCard("Three Visits"),
  deckCard("Nature's Lore"),
  deckCard("Birds of Paradise"),
  deckCard("Llanowar Elves"),
  deckCard("Elvish Mystic"),
  deckCard("Sakura-Tribe Elder"),
  deckCard("Wood Elves"),
  deckCard("Rhystic Study"),
  deckCard("Mystic Remora"),
  deckCard("Brainstorm"),
  deckCard("Ponder"),
  deckCard("Preordain"),
  deckCard("Night's Whisper"),
  deckCard("Sign in Blood"),
  deckCard("Phyrexian Arena"),
  deckCard("Eternal Witness"),
  deckCard("Mulldrifter"),
  deckCard("Fact or Fiction"),
  deckCard("Sylvan Library"),
  deckCard("Counterspell"),
  deckCard("Swan Song"),
  deckCard("Negate"),
  deckCard("Beast Within"),
  deckCard("Assassin's Trophy"),
  deckCard("Putrefy"),
  deckCard("Doom Blade"),
  deckCard("Go for the Throat"),
  deckCard("Hero's Downfall"),
  deckCard("Pongify"),
  deckCard("Krosan Grip"),
  deckCard("Damnation"),
  deckCard("Toxic Deluge"),
  deckCard("Satyr Wayfinder"),
  deckCard("Stitcher's Supplier"),
  deckCard("Mulch"),
  deckCard("Grisly Salvage"),
  deckCard("Buried Alive"),
  deckCard("Entomb"),
  deckCard("Life from the Loam"),
  deckCard("Ramunap Excavator"),
  deckCard("World Shaper"),
  deckCard("Spore Frog"),
  deckCard("Plaguecrafter"),
  deckCard("Fleshbag Marauder"),
  deckCard("Ravenous Chupacabra"),
  deckCard("Uro, Titan of Nature's Wrath"),
  deckCard("Grave Titan"),
  deckCard("Massacre Wurm"),
  deckCard("Avenger of Zendikar"),
  deckCard("Hornet Queen"),
  deckCard("Jace, Vryn's Prodigy // Jace, Telepath Unbound"),
  deckCard("Search for Azcanta // Azcanta, the Sunken Ruin"),
  deckCard("Delver of Secrets // Insectile Aberration"),
  deckCard("Agadeem's Awakening // Agadeem, the Undercrypt"),
  deckCard("Turntimber Symbiosis // Turntimber, Serpentine Wood"),
  deckCard("Sea Gate Restoration // Sea Gate, Reborn"),
  deckCard("Command Tower"),
  deckCard("Overgrown Tomb"),
  deckCard("Breeding Pool"),
  deckCard("Watery Grave"),
  deckCard("Opulent Palace"),
  deckCard("Llanowar Wastes"),
  deckCard("Underground River"),
  deckCard("Yavimaya Coast"),
  deckCard("Evolving Wilds"),
  deckCard("Terramorphic Expanse"),
  deckCard("Bojuka Bog"),
  deckCard("Reliquary Tower"),
  deckCard("Forest", 9),
  deckCard("Island", 8),
  deckCard("Swamp", 8),
];

/** A legal deck with two commanders: a Partner pair. The rest is the Muldrotha deck, one Forest short. */
const PARTNERS_100: DeckLine[] = [
  deckCard("Thrasios, Triton Hero", 1, "commander"),
  deckCard("Tymna the Weaver", 1, "commander"),
  ...MULDROTHA_100.filter((line) => line.board !== "commander").map((line) =>
    line.name === "Forest" ? { ...line, count: line.count - 1 } : line,
  ),
];

/**
 * The only accounts the preview login can sign in as. Ids and emails are
 * fixed, and the emails use the reserved .invalid domain, so no real person
 * can own one of these accounts.
 */
export const TEST_USERS: readonly TestUser[] = [
  {
    id: "preview-user-newcomer",
    name: "Nova Newcomer",
    email: "nova@preview.magic-vault.invalid",
    blurb: "Brand new. No collections or decks yet.",
    collections: [],
    decks: [],
    achievements: [],
  },
  {
    id: "preview-user-collector",
    name: "Casey Collector",
    email: "casey@preview.magic-vault.invalid",
    blurb: "Three collections with a pile of foils and bulk. No decks.",
    collections: [
      {
        name: "Trade binder",
        cards: [
          card("Lightning Bolt", 4),
          card("Counterspell", 3),
          card("Sol Ring", 2, "foil"),
          card("Llanowar Elves", 4),
          card("Swords to Plowshares", 2),
          card("Brainstorm", 4),
          card("Path to Exile", 3),
          card("Birds of Paradise", 1, "foil"),
        ],
      },
      {
        name: "Bulk commons",
        cards: [
          card("Shock", 12),
          card("Opt", 9),
          card("Giant Growth", 7),
          card("Grizzly Bears", 5),
          card("Mountain", 20),
          card("Island", 20),
          card("Forest", 20),
        ],
      },
      {
        name: "Foils",
        cards: [
          card("Serra Angel", 1, "foil"),
          card("Shivan Dragon", 1, "foil"),
          card("Thoughtseize", 1, "foil"),
          card("Teferi, Hero of Dominaria", 1, "foil"),
        ],
      },
    ],
    decks: [],
    achievements: [],
  },
  {
    id: "preview-user-deckbuilder",
    name: "Dana Deckbuilder",
    email: "dana@preview.magic-vault.invalid",
    blurb: "One staples binder and five decks: three Commander (two a full 100, one with partners), Modern and Pauper.",
    collections: [
      {
        name: "Deck staples",
        cards: [card("Command Tower", 2), card("Arcane Signet", 2), card("Lightning Bolt", 4), card("Mountain", 30)],
      },
    ],
    decks: [
      {
        name: "Atraxa Superfriends",
        format: "commander",
        description: "Proliferate everything.",
        cards: [
          deckCard("Atraxa, Praetors' Voice", 1, "commander"),
          deckCard("Doubling Season"),
          deckCard("Teferi, Hero of Dominaria"),
          deckCard("Sol Ring"),
          deckCard("Arcane Signet"),
          deckCard("Command Tower"),
          deckCard("Cultivate"),
          deckCard("Swords to Plowshares"),
          deckCard("Path to Exile"),
          deckCard("Birds of Paradise"),
          deckCard("Forest", 10),
          deckCard("Island", 10),
        ],
      },
      {
        name: "Mono-Red Burn",
        format: "modern",
        description: "Point it at their face.",
        cards: [
          deckCard("Monastery Swiftspear", 4),
          deckCard("Eidolon of the Great Revel", 4),
          deckCard("Lightning Bolt", 4),
          deckCard("Lava Spike", 4),
          deckCard("Rift Bolt", 4),
          deckCard("Skewer the Critics", 4),
          deckCard("Shock", 4),
          deckCard("Mountain", 18),
          deckCard("Smash to Smithereens", 3, "side"),
        ],
      },
      {
        name: "Muldrotha Graveyard Value",
        format: "commander",
        description: "All 100 cards. Everything in the graveyard is a second chance.",
        cards: MULDROTHA_100,
        topUp: true,
      },
      {
        name: "Thrasios and Tymna",
        format: "commander",
        description: "Two commanders, because both cards have Partner.",
        cards: PARTNERS_100,
        topUp: true,
      },
      {
        name: "Izzet Tempo",
        format: "pauper",
        cards: [
          deckCard("Counterspell", 4),
          deckCard("Opt", 4),
          deckCard("Brainstorm", 4),
          deckCard("Lightning Bolt", 4),
          deckCard("Shock", 4),
          deckCard("Island", 12),
          deckCard("Mountain", 8),
        ],
      },
    ],
    achievements: [],
  },
  {
    id: "preview-user-vintage",
    name: "Vic Vintage",
    email: "vic@preview.magic-vault.invalid",
    blurb: "The pricey one. A Power binder, a Vintage deck and an achievement.",
    collections: [
      {
        name: "Power",
        cards: [
          card("Black Lotus"),
          card("Mox Sapphire"),
          card("Mox Jet"),
          card("Ancestral Recall"),
          card("Time Walk"),
          card("The One Ring", 1, "foil"),
          card("Ragavan, Nimble Pilferer", 2),
          card("Force of Will", 4),
        ],
      },
    ],
    decks: [
      {
        name: "Blue Power",
        format: "vintage",
        cards: [
          deckCard("Black Lotus"),
          deckCard("Mox Sapphire"),
          deckCard("Mox Jet"),
          deckCard("Ancestral Recall"),
          deckCard("Time Walk"),
          deckCard("Force of Will", 4),
          deckCard("Brainstorm"),
          deckCard("Dark Ritual", 4),
          deckCard("Thoughtseize", 4),
          deckCard("Island", 12),
          deckCard("Force of Will", 1, "side"),
        ],
      },
    ],
    achievements: ["untap-step"],
  },
];

export function findTestUser(id: unknown): TestUser | undefined {
  return typeof id === "string" ? TEST_USERS.find((user) => user.id === id) : undefined;
}

type Printing = { id: string; name: string; finishes: Prisma.JsonValue; hasPrice: boolean; releasedAt: string };

/**
 * One printing per card name: the newest English printing that has a price,
 * or the newest English printing if none do. Names with no printing in the
 * database are left out.
 */
export function pickPrintings(rows: Printing[]): Map<string, Printing> {
  const picked = new Map<string, Printing>();
  for (const row of rows) {
    const current = picked.get(row.name);
    const better =
      !current ||
      (row.hasPrice && !current.hasPrice) ||
      (row.hasPrice === current.hasPrice && row.releasedAt > current.releasedAt);
    if (better) picked.set(row.name, row);
  }
  return picked;
}

/** The finish asked for if the printing has it, otherwise its first finish. */
export function pickFinish(finishes: Prisma.JsonValue, wanted: "foil" | "nonfoil" = "nonfoil"): string {
  const known = Array.isArray(finishes) ? finishes.filter((f): f is string => typeof f === "string") : [];
  if (known.length === 0 || known.includes(wanted)) return wanted;
  return known[0]!;
}

async function loadPrintings(prisma: PrismaClient, names: string[]) {
  const rows = await prisma.card.findMany({
    where: { name: { in: names }, lang: "en", image_status: { not: "missing" } },
    select: { id: true, name: true, finishes: true, released_at: true, price: { select: { prices: true } } },
  });
  return pickPrintings(
    rows.map((row) => {
      const prices = row.price?.prices as Record<string, unknown> | null | undefined;
      return {
        id: row.id,
        name: row.name,
        finishes: row.finishes,
        releasedAt: row.released_at ?? "",
        hasPrice: Boolean(prices && (prices.usd ?? prices.usd_foil)),
      };
    }),
  );
}

function deckData(deck: TestDeck, printings: Map<string, Printing>) {
  const entries = new Map<string, { cardId: string; board: string; count: number }>();
  for (const line of deck.cards) {
    const printing = printings.get(line.name);
    if (!printing) continue;
    const board = line.board ?? "main";
    const key = `${printing.id}:${board}`;
    const entry = entries.get(key);
    if (entry) entry.count += line.count;
    else entries.set(key, { cardId: printing.id, board, count: line.count });
  }
  return {
    name: deck.name,
    format: deck.format,
    description: deck.description,
    cardEntries: { create: [...entries.values()] },
  };
}

/** A fixed id per user and deck, so two sign-ins at once can't both add it. */
export function topUpDeckId(userId: string, deckName: string): string {
  return `${userId}--${deckName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

/**
 * Gives an existing test user any topUp deck they don't have, matched by its
 * fixed id or its name. One they deleted comes back on their next sign-in.
 */
async function topUpDecks(prisma: PrismaClient, testUser: TestUser): Promise<void> {
  const wanted = testUser.decks
    .filter((deck) => deck.topUp)
    .map((deck) => ({ deck, id: topUpDeckId(testUser.id, deck.name) }));
  if (wanted.length === 0) return;
  const have = await prisma.deck.findMany({
    where: {
      userId: testUser.id,
      OR: [{ id: { in: wanted.map((w) => w.id) } }, { name: { in: wanted.map((w) => w.deck.name) } }],
    },
    select: { id: true, name: true },
  });
  const missing = wanted.filter(({ deck, id }) => !have.some((row) => row.id === id || row.name === deck.name));
  if (missing.length === 0) return;
  const printings = await loadPrintings(prisma, [
    ...new Set(missing.flatMap(({ deck }) => deck.cards.map((line) => line.name))),
  ]);
  for (const { deck, id } of missing) {
    try {
      await prisma.deck.create({ data: { ...deckData(deck, printings), id, userId: testUser.id } });
    } catch (error) {
      // Two sign-ins at once: the other one already added it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
}

/**
 * Make sure the test user exists. A user that's missing is created with its
 * collections, decks and achievements. A user that already exists is left as
 * it is, so changes made while testing stick around, apart from topUp decks
 * it doesn't have.
 */
export async function ensureTestUser(prisma: PrismaClient, testUser: TestUser): Promise<void> {
  const existing = await prisma.user.findUnique({ where: { id: testUser.id }, select: { email: true } });
  if (existing) {
    if (existing.email !== testUser.email) throw new Error("A non-test user has a test user's id");
    await topUpDecks(prisma, testUser);
    return;
  }

  const names = [
    ...testUser.collections.flatMap((c) => c.cards.map((line) => line.name)),
    ...testUser.decks.flatMap((d) => d.cards.map((line) => line.name)),
  ];
  const printings = names.length > 0 ? await loadPrintings(prisma, [...new Set(names)]) : new Map<string, Printing>();

  const collections = testUser.collections.map((collection) => {
    const entries = new Map<string, { cardId: string; finish: string; count: number }>();
    for (const line of collection.cards) {
      const printing = printings.get(line.name);
      if (!printing) continue;
      const finish = pickFinish(printing.finishes, line.finish);
      const key = `${printing.id}:${finish}`;
      const entry = entries.get(key);
      if (entry) entry.count += line.count;
      else entries.set(key, { cardId: printing.id, finish, count: line.count });
    }
    return { name: collection.name, cardEntries: { create: [...entries.values()] } };
  });

  const decks = testUser.decks.map((deck) => ({
          ...deckData(deck, printings),
          ...(deck.topUp ? { id: topUpDeckId(testUser.id, deck.name) } : {}),
        }));

  try {
    await prisma.user.create({
      data: {
        id: testUser.id,
        name: testUser.name,
        email: testUser.email,
        emailVerified: new Date(),
        collections: { create: collections },
        decks: { create: decks },
        achievements: { create: testUser.achievements.map((key) => ({ key })) },
      },
    });
  } catch (error) {
    // Two picks at once: the other request already made the user.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return;
    throw error;
  }
}
