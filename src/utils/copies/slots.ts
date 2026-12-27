/**
 * What each copy a deck card asks for is filled with, for the drawer (issue
 * 206, step 2). Pure, so the server and tests share it.
 *
 * Until you review the proposed placements, no copy sits in a deck yet. So a
 * slot shows "would go here" for the free copy the review would put there,
 * next to the states from the plan: here, proxy, in another deck, missing.
 */

export type SlotCopy = {
  copyId: string;
  /** The copy's own printing, which can differ from the deck card's. */
  cardId: string;
  setCode: string | null;
  collectorNumber: string | null;
  finish: string;
  collectionName: string;
  /** This printing's picture, and its price in this finish. */
  image?: string | null;
  priceCents?: number | null;
};

export type Slot =
  | { state: "here"; copy: SlotCopy }
  | { state: "proposed"; copy: SlotCopy }
  | { state: "proxy" }
  | { state: "elsewhere"; deckId: string; deckName: string; proposed: boolean; copy: SlotCopy }
  | { state: "missing" };

export type ElsewhereCopy = { deckId: string; deckName: string; proposed: boolean; copy: SlotCopy };

/**
 * Fills the deck card's `count` slots in a set order: copies sitting here,
 * proxies, copies the review would put here, then one slot per copy that's in
 * (or proposed for) another deck, and missing for the rest.
 */
export function buildSlots(input: {
  count: number;
  proxies: number;
  here: SlotCopy[];
  proposedHere: SlotCopy[];
  elsewhere: ElsewhereCopy[];
}): Slot[] {
  const count = Math.max(0, input.count);
  const slots: Slot[] = [];
  const room = () => count - slots.length;

  for (const copy of input.here.slice(0, room())) slots.push({ state: "here", copy });
  const proxies = Math.min(Math.max(0, input.proxies), room());
  for (let i = 0; i < proxies; i += 1) slots.push({ state: "proxy" });
  for (const copy of input.proposedHere.slice(0, room())) slots.push({ state: "proposed", copy });
  for (const other of input.elsewhere.slice(0, room())) slots.push({ state: "elsewhere", ...other });
  while (room() > 0) slots.push({ state: "missing" });
  return slots;
}

/** The pill's numbers, from the slots: "2 here + 1 proxy · 1 missing". */
export function slotCounts(slots: Slot[]) {
  const counts = { here: 0, proposed: 0, proxy: 0, elsewhere: 0, missing: 0 };
  for (const slot of slots) counts[slot.state] += 1;
  return counts;
}

/** "DOM 168 nonfoil", or the finish alone when the printing has no set stored. */
export function copyLabel(copy: Pick<SlotCopy, "setCode" | "collectorNumber" | "finish">): string {
  const printing = [copy.setCode?.toUpperCase(), copy.collectorNumber].filter(Boolean).join(" ");
  return printing ? `${printing} ${copy.finish}` : copy.finish;
}

/** "4 in deck · 2 here + 1 proxy · 1 missing", leaving out what's zero. */
export function summaryLine(counts: Record<Slot["state"], number>, total: number): string {
  const parts = [`${total} in deck`];
  const held = [
    counts.here > 0 ? `${counts.here} here` : null,
    counts.proxy > 0 ? `${counts.proxy} ${counts.proxy === 1 ? "proxy" : "proxies"}` : null,
  ].filter(Boolean);
  if (held.length) parts.push(held.join(" + "));
  if (counts.proposed > 0) parts.push(`${counts.proposed} would go here`);
  if (counts.elsewhere > 0) parts.push(`${counts.elsewhere} in another deck`);
  if (counts.missing > 0) parts.push(`${counts.missing} missing`);
  return parts.join(" · ");
}

/** A run of slots that read the same, shown as one line with a count. */
export type SlotGroup = { slot: Slot; count: number };

/**
 * Folds slots that would read the same into one line ("3 missing" instead of
 * the same line three times): same state, same printing and finish, same deck.
 */
export function groupSlots(slots: Slot[]): SlotGroup[] {
  const groups: SlotGroup[] = [];
  const keyOf = (slot: Slot) => {
    switch (slot.state) {
      case "here":
      case "proposed":
        return `${slot.state}|${copyLabel(slot.copy)}|${slot.copy.collectionName}`;
      case "elsewhere":
        return `${slot.state}|${copyLabel(slot.copy)}|${slot.deckId}|${slot.proposed}`;
      default:
        return slot.state;
    }
  };
  const index = new Map<string, SlotGroup>();
  for (const slot of slots) {
    const key = keyOf(slot);
    const group = index.get(key);
    if (group) group.count += 1;
    else {
      const fresh = { slot, count: 1 };
      index.set(key, fresh);
      groups.push(fresh);
    }
  }
  return groups;
}

/** Slots a real copy can still go in: not filled by a copy here or a proxy. */
export function openSlotCount(slots: Slot[]): number {
  return slots.filter((slot) => slot.state !== "here" && slot.state !== "proxy").length;
}

/**
 * The slots right after you pick a copy, so the drawer changes on the tap: the
 * copy fills the slot that already named it, else a missing one, else the
 * first other open one. `replaceId` is a copy that goes back to make room.
 * Null when there's no open slot.
 */
export function fillSlot(all: Slot[], copy: SlotCopy, replaceId?: string): Slot[] | null {
  const slots = all.map((slot): Slot =>
    replaceId && slot.state === "here" && slot.copy.copyId === replaceId ? { state: "missing" } : slot,
  );
  const named = slots.findIndex(
    (slot) => (slot.state === "proposed" || slot.state === "elsewhere") && slot.copy.copyId === copy.copyId,
  );
  const missing = slots.findIndex((slot) => slot.state === "missing");
  const open = slots.findIndex((slot) => slot.state !== "here" && slot.state !== "proxy");
  const at = named !== -1 ? named : missing !== -1 ? missing : open;
  if (at === -1) return null;
  const rest = slots.filter((_, index) => index !== at);
  const here = rest.filter((slot) => slot.state === "here");
  const others = rest.filter((slot) => slot.state !== "here");
  return [...here, { state: "here", copy }, ...others];
}
