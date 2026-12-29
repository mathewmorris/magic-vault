/**
 * Pure planning for real copies (issue 206, step 1). No database here: the
 * server reads rows, asks these functions what to change, and writes the
 * answer (src/server/copies/sync.ts).
 */

/** A CardsOnCollections row: how many of a printing and finish a collection holds. */
export type CountRow = {
  collectionId: string;
  cardId: string;
  finish: string;
  condition: string;
  language: string;
  count: number;
};

/** A copy that hasn't left the collection. */
export type LiveCopy = {
  id: string;
  collectionId: string;
  cardId: string;
  finish: string;
  deckId: string | null;
  createdAt: Date;
};

export type SyncPlan = {
  /** Copies to make, one entry per copy. */
  create: Omit<CountRow, "count">[];
  /** Copies that leave the collection because its count went down. */
  retire: { id: string; deckId: string | null }[];
};

const rowKey = (row: { collectionId: string; cardId: string; finish: string }) =>
  `${row.collectionId}\u0000${row.cardId}\u0000${row.finish}`;

/**
 * Brings copies in step with the counts: makes copies where a count is
 * higher than the copies, and retires copies where it's lower. Retires free
 * copies before ones sitting in a deck, newest first, so a deck keeps its
 * cards as long as it can. Only pass rows and copies of live (not deleted)
 * collections; anything else is left alone.
 */
export function planSync(rows: CountRow[], copies: LiveCopy[]): SyncPlan {
  const byKey = new Map<string, LiveCopy[]>();
  for (const copy of copies) {
    const key = rowKey(copy);
    const list = byKey.get(key);
    if (list) list.push(copy);
    else byKey.set(key, [copy]);
  }

  const create: SyncPlan["create"] = [];
  const retire: SyncPlan["retire"] = [];
  const seen = new Set<string>();

  const retireExtra = (list: LiveCopy[], extra: number) => {
    const order = [...list].sort(
      (a, b) =>
        Number(a.deckId !== null) - Number(b.deckId !== null) || b.createdAt.getTime() - a.createdAt.getTime(),
    );
    for (const copy of order.slice(0, extra)) retire.push({ id: copy.id, deckId: copy.deckId });
  };

  for (const row of rows) {
    const key = rowKey(row);
    seen.add(key);
    const list = byKey.get(key) ?? [];
    const target = Math.max(0, row.count);
    const copy = {
      collectionId: row.collectionId,
      cardId: row.cardId,
      finish: row.finish,
      condition: row.condition,
      language: row.language,
    };
    for (let i = list.length; i < target; i += 1) create.push(copy);
    if (list.length > target) retireExtra(list, list.length - target);
  }
  // Copies whose row is gone (the collection no longer has that card).
  for (const [key, list] of byKey) {
    if (!seen.has(key)) retireExtra(list, list.length);
  }
  return { create, retire };
}

/** A copy sitting in a deck, with the card it's a printing of. */
export type PlacedCopy = { id: string; deckId: string; board: string; oracleKey: string; createdAt: Date };

/** How many real copies one deck row can hold: its count less its proxies. */
export type DeckRoom = { deckId: string; board: string; oracleKey: string; room: number };

const roomKey = (row: { deckId: string; board: string; oracleKey: string }) =>
  `${row.deckId}\u0000${row.board}\u0000${row.oracleKey}`;

/**
 * Copies that have to come out of a deck because the deck asks for fewer
 * than it holds: you took the card down from 4 to 1, or out of the deck
 * entirely (Mat on PR 215). Newest copies come out first. Only pass copies
 * and rows of live (not deleted) decks, so a deleted deck keeps its copies
 * for when it's recovered.
 */
export function planOverflow(placed: PlacedCopy[], rooms: DeckRoom[]): string[] {
  const room = new Map<string, number>();
  for (const row of rooms) room.set(roomKey(row), (room.get(roomKey(row)) ?? 0) + Math.max(0, row.room));
  const byKey = new Map<string, PlacedCopy[]>();
  for (const copy of placed) {
    const key = roomKey(copy);
    const list = byKey.get(key);
    if (list) list.push(copy);
    else byKey.set(key, [copy]);
  }
  const out: string[] = [];
  for (const [key, list] of byKey) {
    const extra = list.length - (room.get(key) ?? 0);
    if (extra <= 0) continue;
    const newestFirst = [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    out.push(...newestFirst.slice(0, extra).map((copy) => copy.id));
  }
  return out;
}

export const PLACEMENT_BOARDS = ["commander", "main", "side"] as const;

/** A free copy that could be placed, with the card it's a printing of. */
export type FreeCopy = { id: string; cardId: string; oracleKey: string; finish: string };

/** A deck's rows, for proposing which copies go where. */
export type PlacementDeck = {
  deckId: string;
  name: string;
  built: boolean;
  updatedAt: Date;
  entries: {
    cardId: string;
    oracleKey: string;
    board: string;
    count: number;
    proxies: number;
    finish: string;
    exactPrinting: boolean;
    /** Copies already sitting in this deck for this row; those slots are taken. */
    held?: number;
  }[];
};

export type ProposedPlacement = {
  copyId: string;
  deckId: string;
  board: string;
  /** The deck row this copy fills. */
  cardId: string;
  /** The copy's own printing, which may differ from the deck row's. */
  copyCardId: string;
  /** True when the copy isn't the printing and finish the deck lists. */
  otherVersion: boolean;
};

export type PlacementProposal = {
  placements: ProposedPlacement[];
  decks: { deckId: string; name: string; filled: number; missing: number; proxies: number }[];
};

/**
 * Proposes where your free copies go (the review in issue 206; nothing is
 * applied here). Slots a deck already holds a copy for stay as they are. Built decks go first, then
 * the deck you changed most recently. Within a deck: commander, then main,
 * then side. Each slot takes, in order: the same printing and finish, the
 * same printing in another finish, then (unless the row asks for its exact
 * printing) any other printing of the card. Proxies fill their slots without
 * a copy. A copy is only ever proposed once, so it never sits in two decks.
 */
export function proposePlacements(decks: PlacementDeck[], freeCopies: FreeCopy[]): PlacementProposal {
  const pool = [...freeCopies];
  const take = (pick: (copy: FreeCopy) => boolean): FreeCopy | undefined => {
    const index = pool.findIndex(pick);
    return index === -1 ? undefined : pool.splice(index, 1)[0];
  };

  const order = [...decks].sort(
    (a, b) => Number(b.built) - Number(a.built) || b.updatedAt.getTime() - a.updatedAt.getTime(),
  );
  const placements: ProposedPlacement[] = [];
  const summaries: PlacementProposal["decks"] = [];

  for (const deck of order) {
    let filled = 0;
    let missing = 0;
    let proxies = 0;
    const rows = [...deck.entries].sort((a, b) => boardRank(a.board) - boardRank(b.board));
    for (const row of rows) {
      const rowProxies = Math.min(Math.max(0, row.proxies), Math.max(0, row.count));
      proxies += rowProxies;
      const held = Math.min(Math.max(0, row.held ?? 0), Math.max(0, row.count - rowProxies));
      filled += held;
      for (let slot = 0; slot < row.count - rowProxies - held; slot += 1) {
        const copy =
          take((c) => c.cardId === row.cardId && c.finish === row.finish) ??
          take((c) => c.cardId === row.cardId) ??
          (row.exactPrinting ? undefined : take((c) => c.oracleKey === row.oracleKey));
        if (!copy) {
          missing += 1;
          continue;
        }
        filled += 1;
        placements.push({
          copyId: copy.id,
          deckId: deck.deckId,
          board: row.board,
          cardId: row.cardId,
          copyCardId: copy.cardId,
          otherVersion: copy.cardId !== row.cardId || copy.finish !== row.finish,
        });
      }
    }
    summaries.push({ deckId: deck.deckId, name: deck.name, filled, missing, proxies });
  }
  return { placements, decks: summaries };
}

function boardRank(board: string): number {
  const index = (PLACEMENT_BOARDS as readonly string[]).indexOf(board);
  return index === -1 ? PLACEMENT_BOARDS.length : index;
}
