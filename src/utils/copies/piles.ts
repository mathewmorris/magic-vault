import { copyLabel, type Slot, type SlotCopy } from "./slots";

/**
 * Every version of a card you own, one pile per printing and finish, for the
 * magic drawer (issue 207). Pure, so tests cover the order and the picking.
 */

export type Where = { kind: "here" } | { kind: "free" } | { kind: "deck"; deckId: string; deckName: string; proposed: boolean };

export type Pile = {
  /** Printing and finish. */
  key: string;
  /** "DOM 168 nonfoil". */
  label: string;
  copies: { copy: SlotCopy; where: Where }[];
  here: number;
};

/** In this deck first, then versions with a free copy, then ones only in other decks. */
export function pileCopies(slots: Slot[], others: (SlotCopy & { where: Where })[]): Pile[] {
  const all: Pile["copies"] = [
    ...slots.flatMap((slot): Pile["copies"] => {
      if (slot.state === "here") return [{ copy: slot.copy, where: { kind: "here" } }];
      if (slot.state === "proposed") return [{ copy: slot.copy, where: { kind: "free" } }];
      if (slot.state === "elsewhere") {
        const { deckId, deckName, proposed } = slot;
        return [{ copy: slot.copy, where: { kind: "deck", deckId, deckName, proposed } }];
      }
      return [];
    }),
    ...others.map(({ where, ...copy }) => ({ copy, where })),
  ];

  const piles = new Map<string, Pile>();
  for (const item of all) {
    const key = `${item.copy.cardId}|${item.copy.finish}`;
    const pile = piles.get(key) ?? { key, label: copyLabel(item.copy), copies: [], here: 0 };
    pile.copies.push(item);
    if (item.where.kind === "here") pile.here += 1;
    piles.set(key, pile);
  }
  const rank = (pile: Pile) => (pile.here > 0 ? 0 : pile.copies.some(({ where }) => isFree(where)) ? 1 : 2);
  return [...piles.values()].sort((a, b) => rank(a) - rank(b));
}

/** Not sitting in any deck. One the review would put elsewhere is still free to use. */
const isFree = (where: Where) => where.kind === "free" || (where.kind === "deck" && where.proposed);

export type PilePick = {
  copy: SlotCopy;
  /** The deck it comes out of, or null when it's free. */
  fromDeck: string | null;
  /** When every slot is filled: the copy here that goes back to make room. */
  replace: SlotCopy | null;
};

/**
 * What tapping "put this version in" would do: a free copy before one from
 * another deck, into an open slot, or in place of another version that's
 * here. Null when there's nothing to put in, or no room for it.
 */
export function pickFromPile(pile: Pile, slots: Slot[]): PilePick | null {
  const spoken = (where: Where) => (where.kind === "deck" ? (where.proposed ? 1 : 2) : 0);
  const best = pile.copies
    .filter(({ where }) => where.kind !== "here")
    .sort((a, b) => spoken(a.where) - spoken(b.where))[0];
  if (!best) return null;
  const fromDeck = best.where.kind === "deck" && !best.where.proposed ? best.where.deckName : null;
  if (slots.some((slot) => slot.state !== "here" && slot.state !== "proxy")) {
    return { copy: best.copy, fromDeck, replace: null };
  }
  const others = slots.flatMap((slot) =>
    slot.state === "here" && `${slot.copy.cardId}|${slot.copy.finish}` !== pile.key ? [slot.copy] : [],
  );
  const replace = others[others.length - 1];
  return replace ? { copy: best.copy, fromDeck, replace } : null;
}

/** "1 here · 2 free · 1 in Elves" */
export function pileLine(pile: Pile): string {
  const free = pile.copies.filter(({ where }) => isFree(where)).length;
  const decks = new Map<string, number>();
  for (const { where } of pile.copies) {
    if (where.kind === "deck" && !where.proposed) decks.set(where.deckName, (decks.get(where.deckName) ?? 0) + 1);
  }
  return [
    pile.here > 0 ? `${pile.here} here` : null,
    free > 0 ? `${free} free` : null,
    ...[...decks].map(([name, count]) => `${count} in ${name}`),
  ]
    .filter(Boolean)
    .join(" · ");
}
