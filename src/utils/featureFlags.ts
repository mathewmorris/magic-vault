/**
 * Feature flags, read from environment variables so a flag can be flipped
 * per environment (Vercel project settings, .env, homelab .env) without a
 * code change.
 *
 * Flags are off unless the variable is exactly "true", "1", "on" or "yes"
 * (any case). `NEXT_PUBLIC_` flags are inlined into the client bundle at
 * build time, so on Vercel changing one needs a redeploy to take effect.
 *
 * Add new flags to FLAG_ENV below so they're listed in one place.
 */

const FLAG_ENV = {
  /** AI card recognition on /scan (camera -> card detection -> image embedding match). */
  aiScan: "NEXT_PUBLIC_FEATURE_AI_SCAN",
  /** Debug view for the AI scanner: raw corners, detector and score live, plus what was matched. */
  aiScanDebug: "NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG",
  /**
   * Scanned cards wait in a review list on /scan (kept in this browser) and
   * only go into the collection on "Add all". Left unset, it follows
   * aiScanDebug, which is on in previews and the homelab and unset in
   * production, so it's off in production until it's turned on there.
   */
  scanReview: "NEXT_PUBLIC_FEATURE_SCAN_REVIEW",
  /**
   * Deck run v2 (issue 124): good guesses, building a deck, the new live
   * numbers and end screen, and finishes from the scanner's foil read.
   * Off, a deck run works as it did before. Follows aiScanDebug while unset,
   * like scanReview.
   */
  deckRunV2: "NEXT_PUBLIC_FEATURE_DECK_RUN_V2",
  /**
   * The scanner finds the card inside clear and black sleeves too, not only
   * coloured ones (src/utils/recognition/sleeve.ts). Follows aiScanDebug
   * while unset, like scanReview.
   */
  plainSleeves: "NEXT_PUBLIC_FEATURE_PLAIN_SLEEVES",
  /**
   * The three Late Shift looks (Open Late, Phosphor, Lamplight), each in dark and light, and the switcher
   * in the nav. On everywhere unless the variable says off (Mat said to make
   * them live, Dec 3, 2026). Off, the app keeps its classic look.
   * Read at build time by tailwind.config.ts too, so flipping it needs a
   * redeploy.
   */
  themes: "NEXT_PUBLIC_FEATURE_THEMES",
  /**
   * Deck page card views from Reid's feedback (Dec 2026): a Cards view with
   * each card's whole face (the default), and the List view pops the card
   * out on hover, or on tap on a phone. Follows aiScanDebug while unset, like
   * scanReview, so it's on in previews and off in production until it's
   * turned on there.
   */
  deckCardImages: "NEXT_PUBLIC_FEATURE_DECK_CARD_IMAGES",
  /**
   * Foil marker on deck entries (issue 153): mark a card in a deck foil or
   * etched from its row menu, and the List view shows a small foil mark.
   * Follows aiScanDebug while unset, so it's on in previews and off in
   * production until it's turned on there.
   */
  deckFoil: "NEXT_PUBLIC_FEATURE_DECK_FOIL",
  /**
   * Deck page follow-up (issue 153): the Stacked view, folding a board shut
   * from its heading, and the type sidebar and toolbar. Needs deckCardImages
   * too. Follows aiScanDebug while unset, so it's on in previews and off in
   * production until it's turned on there.
   */
  deckStacks: "NEXT_PUBLIC_FEATURE_DECK_STACKS",
  /**
   * Judge Call's Ask tab (issue 161, Reid's idea): ask about cards, rulings,
   * combos and synergy, answered from our card data, Commander Spellbook and
   * EDHREC. Off, Judge Call is only the report chat. Follows aiScanDebug while
   * unset, so it's on in previews and off in production until it's turned on
   * there.
   */
  judgeAsk: "NEXT_PUBLIC_FEATURE_JUDGE_ASK",
  /**
   * "Add to collection" on the deck page (issue 157, from Reid): puts the
   * deck's cards, or only the ones you're missing, into a collection.
   * Follows aiScanDebug while unset, so it's on in previews and off in
   * production until it's turned on there.
   */
  deckToCollection: "NEXT_PUBLIC_FEATURE_DECK_TO_COLLECTION",
  /**
   * Combos and synergy picks on deck pages (issue 160): the deck's combos and
   * the ones a card away from Commander Spellbook, and cards that go with the
   * commander from EDHREC. Follows aiScanDebug while unset, so it's on in
   * previews and off in production until it's turned on there.
   */
  deckCombos: "NEXT_PUBLIC_FEATURE_DECK_COMBOS",
  /**
   * Copies you own and where they are (Mat and Reid, Dec 6): a Built
   * checkbox on decks, proxies on deck cards, a mark on a card whose copy is
   * sitting in another built deck (tap it to see which), and owned counts in
   * the add-cards panels. Follows aiScanDebug while unset, so it's on in
   * previews and off in production until it's turned on there.
   */
  deckCopies: "NEXT_PUBLIC_FEATURE_DECK_COPIES",
  /**
   * The scanner goes by the name first (Mat, Dec 6 2026): a rough name read
   * finds the card, then the set code, number, year and symbol pick the
   * printing, and when they can't it asks only which printing. Follows
   * aiScanDebug while unset, so it's on in previews and off in production
   * until it's turned on there.
   */
  scanNameFirst: "NEXT_PUBLIC_FEATURE_SCAN_NAME_FIRST",
  /**
   * The scanner compares the set symbol at the size it was read, outline and
   * holes included, and finds wide symbols like M12's box. Follows
   * aiScanDebug while unset, so it's on in previews and off in production
   * until it's turned on there.
   */
  scanSymbolSized: "NEXT_PUBLIC_FEATURE_SCAN_SYMBOL_SIZED",
  /**
   * Deck sharing (issue 176, Mat and Reid): the owner turns sharing on for a
   * deck, and anyone signed in with its link sees it read only. Off, decks
   * are owner-only like before. Follows aiScanDebug while unset, so it's on
   * in previews and off in production until it's turned on there.
   */
  deckSharing: "NEXT_PUBLIC_FEATURE_DECK_SHARING",
  /**
   * The card page's Your copies panel goes printing by printing (Reid,
   * issue 181): how many of each printing you have and which collections and
   * decks hold it. Follows aiScanDebug while unset, so it's on in previews
   * and off in production until it's turned on there.
   */
  cardCopiesByPrinting: "NEXT_PUBLIC_FEATURE_CARD_COPIES_BY_PRINTING",
  /**
   * A card back per look (Mat, Dec 20 2026): the back that holds a card's
   * place while its picture loads is a Magic Vault sleeve drawn for the look
   * you're in, and one look shows the real Magic back instead
   * (src/components/cardBacks). Settings shows all three. Needs themes on.
   * Follows aiScanDebug while unset, so it's on in previews and off in
   * production until it's turned on there.
   */
  cardBacks: "NEXT_PUBLIC_FEATURE_CARD_BACKS",
  /**
   * A heads-up when a newer deploy is live (issue 133, Mat's Judge Call
   * report): a small card at the top says Magic Vault got an update, with
   * Refresh and Later, instead of a refresh changing the page out of nowhere
   * (src/components/updateNotice). Follows aiScanDebug while unset, so it's
   * on in previews and off in production until it's turned on there.
   */
  updateNotice: "NEXT_PUBLIC_FEATURE_UPDATE_NOTICE",
  /**
   * Forgiving card search in the add-cards panels (Mat, Dec 19): finds names
   * spelled a bit off, lists your own cards first, puts cards legal in a
   * deck's format before the rest, and the arrow keys and Enter move through
   * the names. Follows aiScanDebug while unset, so it's on in previews and
   * off in production until it's turned on there.
   */
  addSuggest: "NEXT_PUBLIC_FEATURE_ADD_SUGGEST",
  /**
   * Foil and non-foil copies of one card side by side in a collection
   * (issue 182, Reid): "+ Foil" on a card adds a foil copy next to the
   * non-foil one, "Make 1 foil" splits one copy off, and the add panel can add
   * a printing as foil. Follows aiScanDebug while unset, so it's on in
   * previews and off in production until it's turned on there.
   */
  splitFinishes: "NEXT_PUBLIC_FEATURE_SPLIT_FINISHES",
  /**
   * "+1" on a deck card you already own enough of (issue 198, Reid): adds
   * one more copy to the deck page's collection, so you can log extra copies
   * without leaving the deck. Needs deckToCollection too. Follows aiScanDebug
   * while unset, so it's on in previews and off in production until it's
   * turned on there.
   */
  deckAddCopies: "NEXT_PUBLIC_FEATURE_DECK_ADD_COPIES",
  /**
   * Real copies (issue 206, step 1): each card you own becomes its own copy
   * that a deck can hold, with a history. Step 1 has no screens: the copies
   * are kept in step with your collection counts, and the app can propose
   * where your copies go in your decks without moving anything. Follows
   * aiScanDebug while unset, so it's on in previews and off in production
   * until it's turned on there.
   */
  copyTracking: "NEXT_PUBLIC_FEATURE_COPY_TRACKING",
  /**
   * The magic drawer (issue 207): the Manage drawer slides open, and every
   * version of the card you own fans out so you can pick which goes in the
   * deck. Needs copyTracking too. Follows aiScanDebug while unset, so it's on
   * in previews and off in production until it's turned on there.
   */
  magicDrawer: "NEXT_PUBLIC_FEATURE_MAGIC_DRAWER",
} as const;

export type FeatureFlag = keyof typeof FLAG_ENV;

const TRUE_VALUES = new Set(["true", "1", "on", "yes"]);

export function parseFlag(value: string | undefined | null): boolean {
  return value != null && TRUE_VALUES.has(value.trim().toLowerCase());
}

// Next.js only inlines NEXT_PUBLIC_ variables that are written out literally,
// so each one has to be read by name here rather than via process.env[name].
function rawFlagValues(): Record<FeatureFlag, string | undefined> {
  return {
    aiScan: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN,
    aiScanDebug: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG,
    scanReview: process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW,
    deckRunV2: process.env.NEXT_PUBLIC_FEATURE_DECK_RUN_V2,
    plainSleeves: process.env.NEXT_PUBLIC_FEATURE_PLAIN_SLEEVES,
    themes: process.env.NEXT_PUBLIC_FEATURE_THEMES,
    deckCardImages: process.env.NEXT_PUBLIC_FEATURE_DECK_CARD_IMAGES,
    deckFoil: process.env.NEXT_PUBLIC_FEATURE_DECK_FOIL,
    deckStacks: process.env.NEXT_PUBLIC_FEATURE_DECK_STACKS,
    judgeAsk: process.env.NEXT_PUBLIC_FEATURE_JUDGE_ASK,
    deckToCollection: process.env.NEXT_PUBLIC_FEATURE_DECK_TO_COLLECTION,
    deckCombos: process.env.NEXT_PUBLIC_FEATURE_DECK_COMBOS,
    deckCopies: process.env.NEXT_PUBLIC_FEATURE_DECK_COPIES,
    scanNameFirst: process.env.NEXT_PUBLIC_FEATURE_SCAN_NAME_FIRST,
    scanSymbolSized: process.env.NEXT_PUBLIC_FEATURE_SCAN_SYMBOL_SIZED,
    deckSharing: process.env.NEXT_PUBLIC_FEATURE_DECK_SHARING,
    cardCopiesByPrinting: process.env.NEXT_PUBLIC_FEATURE_CARD_COPIES_BY_PRINTING,
    cardBacks: process.env.NEXT_PUBLIC_FEATURE_CARD_BACKS,
    addSuggest: process.env.NEXT_PUBLIC_FEATURE_ADD_SUGGEST,
    updateNotice: process.env.NEXT_PUBLIC_FEATURE_UPDATE_NOTICE,
    splitFinishes: process.env.NEXT_PUBLIC_FEATURE_SPLIT_FINISHES,
    deckAddCopies: process.env.NEXT_PUBLIC_FEATURE_DECK_ADD_COPIES,
    copyTracking: process.env.NEXT_PUBLIC_FEATURE_COPY_TRACKING,
    magicDrawer: process.env.NEXT_PUBLIC_FEATURE_MAGIC_DRAWER,
  };
}

/** Flags that follow another one while their own variable is unset (or blank). */
const FOLLOWS: Partial<Record<FeatureFlag, FeatureFlag>> = {
  scanReview: "aiScanDebug",
  deckRunV2: "aiScanDebug",
  plainSleeves: "aiScanDebug",
  deckCardImages: "aiScanDebug",
  deckFoil: "aiScanDebug",
  deckStacks: "aiScanDebug",
  judgeAsk: "aiScanDebug",
  deckToCollection: "aiScanDebug",
  deckCombos: "aiScanDebug",
  deckCopies: "aiScanDebug",
  scanNameFirst: "aiScanDebug",
  scanSymbolSized: "aiScanDebug",
  deckSharing: "aiScanDebug",
  cardCopiesByPrinting: "aiScanDebug",
  cardBacks: "aiScanDebug",
  addSuggest: "aiScanDebug",
  updateNotice: "aiScanDebug",
  splitFinishes: "aiScanDebug",
  deckAddCopies: "aiScanDebug",
  copyTracking: "aiScanDebug",
  magicDrawer: "aiScanDebug",
};

/** Flags that are on while their own variable is unset (or blank). */
const ON_BY_DEFAULT: ReadonlySet<FeatureFlag> = new Set<FeatureFlag>(["themes"]);

export function isFeatureEnabled(flag: FeatureFlag): boolean {
  const own = rawFlagValues()[flag];
  const leader = FOLLOWS[flag];
  const unset = own === undefined || own.trim() === "";
  if (unset && ON_BY_DEFAULT.has(flag)) return true;
  if (leader && unset) return isFeatureEnabled(leader);
  return parseFlag(own);
}

export function flagEnvName(flag: FeatureFlag): string {
  return FLAG_ENV[flag];
}
