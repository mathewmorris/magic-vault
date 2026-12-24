"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

import { iconButton } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { api } from "~/utils/api";
import { copyLabel, groupSlots, summaryLine, type Slot, type SlotGroup } from "~/utils/copies/slots";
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
  addMissing?: { to: string; adding: boolean; onAdd: () => void };
};

const BOARD_NAMES: Record<DeckBoard, string> = { commander: "commander", main: "main deck", side: "sideboard" };

const sectionHeading = `text-xs font-semibold uppercase tracking-wide ${mutedText}`;
const line = "flex items-baseline justify-between gap-3 text-sm";

const STATE_TONE: Record<Slot["state"], string> = {
  here: "text-green-700 dark:text-green-400",
  proposed: "text-purple-700 dark:text-purple-300",
  proxy: "text-gray-700 dark:text-gray-300",
  elsewhere: "text-amber-700 dark:text-amber-400",
  missing: "text-red-600 dark:text-red-400",
};

function SlotLine({ group }: { group: SlotGroup }) {
  const { slot, count } = group;
  const times = count > 1 ? `${count}× ` : "";
  switch (slot.state) {
    case "here":
      return (
        <li className={line}>
          <span>
            {times}
            {copyLabel(slot.copy)}
          </span>
          <span className={STATE_TONE.here}>in this deck</span>
        </li>
      );
    case "proposed":
      return (
        <li className={line}>
          <span>
            {times}
            {copyLabel(slot.copy)} <span className={mutedText}>from {slot.copy.collectionName}</span>
          </span>
          <span className={STATE_TONE.proposed}>would go here</span>
        </li>
      );
    case "proxy":
      return (
        <li className={line}>
          <span>
            {count > 1 ? `${count} proxies` : "Proxy"}
          </span>
          <span className={STATE_TONE.proxy}>stand-in</span>
        </li>
      );
    case "elsewhere":
      return (
        <li className={line}>
          <span>
            {times}
            {copyLabel(slot.copy)}
          </span>
          <span className={STATE_TONE.elsewhere}>
            {slot.proposed ? `would go to ${slot.deckName}` : `in ${slot.deckName}`}
          </span>
        </li>
      );
    case "missing":
      return (
        <li className={line}>
          <span className={mutedText}>
            {count > 1 ? `${count} copies` : "1 copy"} to get
          </span>
          <span className={STATE_TONE.missing}>missing</span>
        </li>
      );
  }
}

const EVENT_WORDS: Record<string, (deckName: string | null) => string> = {
  added: () => "came into your collection",
  removed: () => "left your collection",
  placed: (deck) => `went into ${deck ?? "a deck"}`,
  freed: (deck) => `came out of ${deck ?? "a deck"}`,
};

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/**
 * The "Manage this card" drawer the pill opens (issue 206, step 2): each copy
 * the deck asks for and what fills it, your other copies, and their history.
 * Read only for now. A side panel on wide screens, a bottom sheet on phones;
 * it floats over the list, so nothing underneath moves.
 */
export default function CardDrawer({ deckId, card, onClose, addMissing }: CardDrawerProps) {
  const headingId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const input = { deckId, cardId: card.cardId, board: card.board };
  // Bring copies in step with the collection first (usually nothing to do),
  // so the drawer never shows a count from before your latest adds.
  const sync = api.copies.sync.useMutation();
  const syncRef = useRef(sync.mutate);
  useEffect(() => {
    syncRef.current();
  }, []);
  const synced = sync.isSuccess || sync.isError;
  const query = api.copies.card.useQuery(input, { staleTime: 10_000, enabled: synced });

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [onClose]);

  const data = query.data;
  const panel = (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      data-testid="card-drawer"
      className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[80vh] flex-col gap-4 overflow-y-auto rounded-t-2xl border border-gray-200 bg-white p-4 text-gray-900 shadow-2xl focus:outline-none dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-96 sm:rounded-none sm:rounded-l-2xl"
    >
      <div aria-hidden="true" className="mx-auto h-1 w-10 shrink-0 rounded-full bg-gray-300 dark:bg-gray-700 sm:hidden" />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={headingId} className="truncate font-semibold">
            Manage: {card.name}
          </h2>
          <p className={`text-xs ${mutedText}`}>
            {data
              ? `${summaryLine(data.counts, data.count)} · ${BOARD_NAMES[card.board]}`
              : BOARD_NAMES[card.board]}
          </p>
        </div>
        <button type="button" className={`${iconButton} shrink-0`} aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      {card.missing && addMissing && (
        <button
          type="button"
          className="self-start rounded-full bg-pink-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-pink-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-50"
          disabled={addMissing.adding}
          aria-label={`Add ${card.missing.quantity} ${card.name} to ${addMissing.to}`}
          onClick={addMissing.onAdd}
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
            <p className={`rounded-xl bg-purple-50 px-3 py-2 text-xs text-purple-900 dark:bg-purple-950/50 dark:text-purple-200`}>
              Your copies aren&apos;t in this deck yet. &quot;Would go here&quot; is where they land once you{" "}
              <Link href="/decks/placements" className="font-semibold underline">
                review and put them in
              </Link>
              .
            </p>
          )}
          <section aria-label="This deck" className="flex flex-col gap-1.5">
            <h3 className={sectionHeading}>This deck{data.exactPrinting ? " · exact printing" : ""}</h3>
            <ul className="flex flex-col gap-1" data-testid="drawer-slots">
              {groupSlots(data.slots).map((group, index) => (
                <SlotLine key={index} group={group} />
              ))}
            </ul>
          </section>

          <section aria-label="Your other copies" className="flex flex-col gap-1.5">
            <h3 className={sectionHeading}>Your other copies</h3>
            {data.otherCopies.length === 0 ? (
              <p className={`text-sm ${mutedText}`}>No other copies of this card.</p>
            ) : (
              <ul className="flex flex-col gap-1" data-testid="drawer-other-copies">
                {data.otherCopies.map((copy) => (
                  <li key={copy.copyId} className={line}>
                    <span>{copyLabel(copy)}</span>
                    <span className={mutedText}>
                      {copy.where.kind === "free"
                        ? `free in ${copy.collectionName}`
                        : copy.where.proposed
                          ? `would go to ${copy.where.deckName}`
                          : `in ${copy.where.deckName}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="History" className="flex flex-col gap-1.5">
            <h3 className={sectionHeading}>History</h3>
            {data.history.length === 0 ? (
              <p className={`text-sm ${mutedText}`}>No moves yet.</p>
            ) : (
              <ul className="flex flex-col gap-1" data-testid="drawer-history">
                {data.history.map((event, index) => (
                  <li key={index} className={line}>
                    <span>
                      {copyLabel(event.copy)} {(EVENT_WORDS[event.kind] ?? (() => event.kind))(event.deckName)}
                    </span>
                    <span className={`shrink-0 whitespace-nowrap ${mutedText}`}>{shortDate.format(new Date(event.createdAt))}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className={`text-xs ${mutedText}`}>Moving a copy from here comes next.</p>
        </>
      )}
    </div>
  );

  return createPortal(panel, document.body);
}
