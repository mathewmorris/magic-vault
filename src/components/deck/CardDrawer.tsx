"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { iconButton } from "~/components/collection/ui";
import { SHEET_HEIGHT, tapSheet, useIsPhone, useScrollLock, useSheetDrag } from "~/components/deck/bottomSheet";
import {
  ArrowIcon,
  CheckIcon,
  CollectionIcon,
  DeckIcon,
  MissingIcon,
  ProxyIcon,
  UndoIcon,
} from "~/components/copies/icons";
import { mutedText } from "~/components/home/styles";
import { api } from "~/utils/api";
import { copyLabel, groupSlots, showAdded, summaryLine, type Slot, type SlotGroup } from "~/utils/copies/slots";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import { type Finish } from "~/utils/price";

export type ManagedCard = {
  cardId: string;
  name: string;
  board: DeckBoard;
  missing?: { finish: Finish; quantity: number };
};

type CardDrawerProps = {
  deckId: string;
  card: ManagedCard;
  onClose: () => void;
  /**
   * Today's one-tap add of the missing copies, kept here until the smart
   * adds land (step 4). Left out, there's no add button.
   */
  addMissing?: { to: string; adding: boolean; onAdd: () => Promise<boolean> };
  /**
   * The deck's live count for this card, and whether its changes have reached
   * the server. When the count changes and settles, the drawer checks again
   * in place, so copies the deck no longer asks for go back to the collection.
   */
  deckCount?: { count: number; proxies: number; settled: boolean };
};

const BOARD_NAMES: Record<DeckBoard, string> = { commander: "Commander", main: "Main deck", side: "Sideboard" };

const sectionHeading = `text-xs font-semibold uppercase tracking-wide ${mutedText}`;
const line = "flex items-center justify-between gap-3 text-sm";

/** Each state's colours and icon, shared by the strip and the lines. */
const STATE_LOOK: Record<Slot["state"], { tone: string; box: string; Icon: typeof CheckIcon; word: string }> = {
  here: {
    tone: "text-green-700 dark:text-green-400",
    box: "border-green-500 bg-green-100 text-green-700 dark:border-green-500 dark:bg-green-950 dark:text-green-400",
    Icon: CheckIcon,
    word: "In deck",
  },
  proposed: {
    tone: "text-purple-700 dark:text-purple-300",
    box: "border-purple-400 bg-purple-50 text-purple-700 dark:border-purple-400 dark:bg-purple-950 dark:text-purple-300",
    Icon: ArrowIcon,
    word: "Ready to put in",
  },
  proxy: {
    tone: "text-gray-700 dark:text-gray-300",
    box: "border-dashed border-gray-400 bg-gray-50 text-gray-600 dark:bg-gray-900 dark:text-gray-300",
    Icon: ProxyIcon,
    word: "Proxy",
  },
  elsewhere: {
    tone: "text-amber-700 dark:text-amber-400",
    box: "border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
    Icon: DeckIcon,
    word: "Other deck",
  },
  missing: {
    tone: "text-red-600 dark:text-red-400",
    box: "border-dashed border-red-400 bg-white text-red-600 dark:bg-gray-950 dark:text-red-400",
    Icon: MissingIcon,
    word: "Missing",
  },
};

/** One small card per copy the deck asks for, coloured by what fills it. */
function SlotStrip({ slots }: { slots: Slot[] }) {
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="Each copy the deck asks for" data-testid="drawer-strip">
      {slots.map((slot, index) => {
        const look = STATE_LOOK[slot.state];
        return (
          <li
            key={index}
            className={`flex h-10 w-7 items-center justify-center rounded border-2 ${look.box}`}
            title={look.word}
          >
            <look.Icon className="h-4 w-4" />
            <span className="sr-only">{look.word}</span>
          </li>
        );
      })}
    </ol>
  );
}

function StateIcon({ state }: { state: Slot["state"] }) {
  const look = STATE_LOOK[state];
  return (
    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${look.box}`}>
      <look.Icon className="h-3.5 w-3.5" />
    </span>
  );
}

function SlotLine({ group, ownSome }: { group: SlotGroup; ownSome: boolean }) {
  const { slot, count } = group;
  const times = count > 1 ? <span className="font-semibold">{count}× </span> : null;
  const look = STATE_LOOK[slot.state];
  let what: ReactNode;
  let where: string;
  switch (slot.state) {
    case "here":
      what = copyLabel(slot.copy);
      where = "In deck";
      break;
    case "proposed":
      what = (
        <>
          {copyLabel(slot.copy)}{" "}
          <span className={`inline-flex items-center gap-1 ${mutedText}`}>
            <CollectionIcon className="h-3 w-3" />
            {slot.copy.collectionName}
          </span>
        </>
      );
      where = "Ready to put in";
      break;
    case "proxy":
      what = "Proxy";
      where = "Stand-in";
      break;
    case "elsewhere":
      what = copyLabel(slot.copy);
      where = slot.proposed ? `Going to ${slot.deckName}` : `In ${slot.deckName}`;
      break;
    case "missing":
      // You may own the card, with every copy already used elsewhere (say,
      // this deck's sideboard): then it's not "not owned" (Mat, Dec 31).
      what = ownSome ? "No free copy" : "Not owned";
      where = "Missing";
      break;
  }
  return (
    <li className={line}>
      <span className="flex min-w-0 items-center gap-2">
        <StateIcon state={slot.state} />
        <span className="min-w-0">
          {times}
          {what}
        </span>
      </span>
      <span className={`shrink-0 text-right font-semibold ${look.tone}`}>{where}</span>
    </li>
  );
}

const EVENT_LOOK: Record<string, { Icon: typeof CheckIcon; words: (deckName: string | null) => string }> = {
  added: { Icon: CollectionIcon, words: () => "Added to your collection" },
  removed: { Icon: MissingIcon, words: () => "Left your collection" },
  placed: { Icon: ArrowIcon, words: (deck) => `Went into ${deck ?? "a deck"}` },
  freed: { Icon: UndoIcon, words: (deck) => `Came out of ${deck ?? "a deck"}` },
};

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/**
 * The "Manage this card" drawer the pill opens (issue 206, step 2): each copy
 * the deck asks for and what fills it, your other copies, and their history.
 * Read only for now. A side panel on wide screens, a bottom sheet on phones;
 * it floats over the list, so nothing underneath moves.
 */
export default function CardDrawer({ deckId, card, onClose, addMissing, deckCount }: CardDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  const sheet = useSheetDrag();
  // Shrunk to its small bar, the sheet lets you use the page again.
  const minimized = phone && sheet.snap === "min";
  useScrollLock(!minimized);
  const input = { deckId, cardId: card.cardId, board: card.board };
  // Bring copies in step with the collection (usually nothing to do). Each
  // sync is followed by a fresh read, so the drawer catches up with your
  // latest adds without waiting on a cache to go stale.
  const utils = api.useUtils();
  // Set once the first sync is done and never cleared, so a later sync (after
  // Add missing) updates the drawer in place instead of flashing "Loading".
  const [synced, setSynced] = useState(false);
  const sync = api.copies.sync.useMutation({
    onSettled: () => {
      setSynced(true);
      void utils.copies.card.invalidate(input);
      // The deck page's pills count from the same copies.
      void utils.copies.deckRows.invalidate({ deckId });
    },
  });
  const syncRef = useRef(sync.mutate);
  useEffect(() => {
    syncRef.current();
  }, []);
  // Taking the card down (or up) in the deck while the drawer is open, say
  // from its small bar on a phone: check again once the change is saved.
  const countKey = deckCount ? `${deckCount.count}/${deckCount.proxies}` : null;
  const syncedFor = useRef(countKey);
  useEffect(() => {
    if (!deckCount?.settled || countKey === syncedFor.current) return;
    syncedFor.current = countKey;
    syncRef.current();
  }, [countKey, deckCount?.settled]);
  // Read only once the first sync is done, so the first numbers are already right.
  const query = api.copies.card.useQuery(input, { enabled: synced });

  // Adding the missing copies shows them in the drawer straight away, as
  // copies ready to put in, and then checks with the server.
  const [justAdded, setJustAdded] = useState(false);
  async function addMissingNow() {
    if (!addMissing || !card.missing) return;
    const { finish, quantity } = card.missing;
    const before = utils.copies.card.getData(input);
    if (before) utils.copies.card.setData(input, showAdded(before, { finish, quantity, collectionName: addMissing.to }));
    setJustAdded(true);
    const added = await addMissing.onAdd();
    if (!added) {
      if (before) utils.copies.card.setData(input, before);
      setJustAdded(false);
      return;
    }
    sync.mutate();
  }

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    // A tap outside shrinks the phone sheet to its small bar; only the X
    // (or Escape) closes it. The side panel on wider screens closes.
    const onPointer = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      if (phone) sheet.setSnap("min");
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [onClose, phone, sheet.setSnap]);

  const data = query.data;
  // On phones the drawer is a bottom sheet you can drag: up for full height,
  // down to shrink it to a small bar. Wider screens get a side panel.
  const sheetStyle = phone
    ? {
        height: `min(calc(${SHEET_HEIGHT[sheet.snap]} + ${Math.max(0, sheet.pulledUp)}px), ${SHEET_HEIGHT.full})`,
        transform: sheet.pulledUp < 0 ? `translateY(${-sheet.pulledUp}px)` : undefined,
        transition: sheet.dragging ? "none" : undefined,
      }
    : undefined;
  const panel = (
    <>
    {!minimized && <div aria-hidden="true" className="fixed inset-0 z-[59] bg-gray-950/40" />}
    <div
      ref={panelRef}
      role="dialog"
      aria-modal={!minimized}
      style={sheetStyle}
      data-snap={phone ? sheet.snap : undefined}
      aria-label={`Manage: ${card.name}`}
      tabIndex={-1}
      data-testid="card-drawer"
      className={`fixed inset-x-0 bottom-0 z-[60] flex flex-col gap-4 ${minimized ? "overflow-hidden" : "overflow-y-auto"} overscroll-contain rounded-t-2xl border border-gray-200 bg-white px-4 pb-4 text-gray-900 shadow-2xl focus:outline-none motion-safe:transition-[height,transform] motion-safe:duration-200 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:w-96 sm:rounded-none sm:rounded-l-2xl sm:pt-4`}
    >
      <button
        type="button"
        aria-label={sheet.snap === "min" ? "Open the drawer" : sheet.snap === "half" ? "Open all the way" : "Make smaller"}
        data-testid="drawer-handle"
        className="sticky top-0 z-10 -mx-4 flex shrink-0 touch-none cursor-grab justify-center bg-inherit pb-2 pt-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 active:cursor-grabbing sm:hidden"
        {...sheet.handlers}
        // Enter or Space on the handle (a click with no pointer) also switches size.
        onClick={(event) => {
          if (event.detail === 0) sheet.setSnap(tapSheet);
        }}
      >
        <span aria-hidden="true" className="h-1.5 w-12 rounded-full bg-gray-300 dark:bg-gray-700" />
      </button>
      <div className="flex items-start gap-3">
        <span
          className={`relative aspect-[488/680] w-16 shrink-0 overflow-hidden rounded-md bg-gray-100 shadow-sm dark:bg-gray-900 ${minimized ? "hidden" : "block"}`}
        >
          {data?.image && <Image src={data.image} alt="" fill sizes="64px" className="object-cover" unoptimized />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate font-semibold">
                {card.name}
              </h2>
              <p className={`text-xs ${mutedText}`}>
                {BOARD_NAMES[card.board]}
                {data ? ` · ${data.count} ${data.count === 1 ? "copy" : "copies"}` : ""}
                {data?.exactPrinting ? " · exact printing" : ""}
              </p>
            </div>
            <button type="button" className={`${iconButton} shrink-0`} aria-label="Close" onClick={onClose}>
              ×
            </button>
          </div>
          {data && <SlotStrip slots={data.slots} />}
          {data && <span className="sr-only">{summaryLine(data.counts, data.count)}</span>}
        </div>
      </div>

      {card.missing && addMissing && justAdded && (
        // Takes the button's place at the same height, so nothing below moves.
        <p data-testid="drawer-added" className="flex items-center gap-1.5 self-start py-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckIcon className="h-4 w-4" />
          Added {card.missing.quantity} to {addMissing.to}
        </p>
      )}
      {card.missing && addMissing && !justAdded && (
        <button
          type="button"
          className="self-start rounded-full bg-pink-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-pink-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-50"
          disabled={addMissing.adding}
          aria-label={`Add ${card.missing.quantity} ${card.name} to ${addMissing.to}`}
          onClick={() => void addMissingNow()}
        >
          {addMissing.adding ? "Adding..." : `Add ${card.missing.quantity} missing to ${addMissing.to}`}
        </button>
      )}

      {!synced || query.isLoading ? (
        <p className={`text-sm ${mutedText}`}>Loading your copies...</p>
      ) : query.isError || !data ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            Couldn&apos;t load your copies.
          </p>
          <button type="button" className="text-sm font-semibold text-pink-600 underline dark:text-pink-300" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {data.counts.proposed > 0 && (
            <Link
              href="/decks/placements"
              className="flex items-center gap-2 rounded-xl bg-purple-50 px-3 py-2 text-sm font-semibold text-purple-900 hover:underline dark:bg-purple-950/50 dark:text-purple-200"
            >
              <ArrowIcon />
              Put your copies in this deck
            </Link>
          )}
          <section aria-label="This deck" className="flex flex-col gap-1.5">
            <h3 className={sectionHeading}>This deck</h3>
            <ul className="flex flex-col gap-1.5" data-testid="drawer-slots">
              {groupSlots(data.slots).map((group, index) => (
                <SlotLine key={index} group={group} ownSome={data.otherCopies.length > 0} />
              ))}
            </ul>
          </section>

          {data.otherCopies.length > 0 && (
            <section aria-label="Your other copies" className="flex flex-col gap-1.5">
              <h3 className={sectionHeading}>Your other copies</h3>
              <ul className="flex flex-col gap-1.5" data-testid="drawer-other-copies">
                {data.otherCopies.map((copy) => (
                  <li key={copy.copyId} className={line}>
                    <span className="flex min-w-0 items-center gap-2">
                      {copy.where.kind === "free" ? <CollectionIcon /> : <DeckIcon />}
                      {copyLabel(copy)}
                    </span>
                    <span className={`shrink-0 text-right ${mutedText}`}>
                      {copy.where.kind === "free"
                        ? copy.collectionName
                        : copy.where.deckId === deckId && copy.where.board
                          ? // Another board of this deck: say which, not the deck's own name.
                            `${copy.where.proposed ? "Going to" : "In"} this deck's ${(BOARD_NAMES[copy.where.board as DeckBoard] ?? copy.where.board).toLowerCase()}`
                          : copy.where.proposed
                            ? `Going to ${copy.where.deckName}`
                            : `In ${copy.where.deckName}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.history.length > 0 && (
            <section aria-label="History" className="flex flex-col gap-1.5">
              <h3 className={sectionHeading}>History</h3>
              <ul className="flex flex-col gap-1.5" data-testid="drawer-history">
                {data.history.map((event, index) => {
                  const look = EVENT_LOOK[event.kind];
                  const Icon = look?.Icon ?? CollectionIcon;
                  return (
                    <li key={index} className={line}>
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon className={`h-4 w-4 ${mutedText}`} />
                        <span className="min-w-0" title={copyLabel(event.copy)}>
                          {look ? look.words(event.deckName) : event.kind}
                        </span>
                      </span>
                      <span className={`shrink-0 whitespace-nowrap ${mutedText}`}>{shortDate.format(new Date(event.createdAt))}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
    </>
  );

  return createPortal(panel, document.body);
}
