/** What card.owned says about one card, as far as these labels need. */
export type OwnedCounts = {
  thisPrinting: number;
  anyPrinting: number;
  inDecks: { count: number; deckId?: string; name?: string; built?: boolean }[];
};

/**
 * "You have 3", "You have 3 (2 of this printing)" or "You have 2 in other
 * printings". Null when you have none.
 */
export function ownedLabel(owned: OwnedCounts | undefined): string | null {
  if (!owned || owned.anyPrinting === 0) return null;
  const { thisPrinting, anyPrinting } = owned;
  if (thisPrinting === anyPrinting) return `You have ${anyPrinting}`;
  if (thisPrinting === 0) return `You have ${anyPrinting} in other printings`;
  return `You have ${anyPrinting} (${thisPrinting} of this printing)`;
}

/** "In 1 deck", "In 3 decks". Null when it's in none. */
export function inDecksLabel(owned: OwnedCounts | undefined): string | null {
  const decks = owned?.inDecks.length ?? 0;
  if (decks === 0) return null;
  return `In ${decks} ${decks === 1 ? "deck" : "decks"}`;
}


/**
 * One line for an add-cards panel: "Own 3 · in Elves (built), Burn" or
 * "Own none". Leaves out the deck you're adding to.
 */
export function ownedElsewhereLabel(owned: OwnedCounts | undefined, skipDeckId?: string): string {
  const own = owned && owned.anyPrinting > 0 ? `Own ${owned.anyPrinting}` : "Own none";
  const decks = (owned?.inDecks ?? []).filter((deck) => deck.deckId === undefined || deck.deckId !== skipDeckId);
  if (decks.length === 0) return own;
  const sorted = [...decks].sort((a, b) => Number(b.built ?? false) - Number(a.built ?? false));
  const shown = sorted.slice(0, 2).map((deck) => `${deck.name ?? "a deck"}${deck.built ? " (built)" : ""}`);
  const more = sorted.length > 2 ? ` +${sorted.length - 2}` : "";
  return `${own} · in ${shown.join(", ")}${more}`;
}
