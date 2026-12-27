"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { iconButton } from "~/components/collection/ui";
import {
  ArrowIcon,
  CheckIcon,
  CollectionIcon,
  DeckIcon,
  MissingIcon,
  ProxyIcon,
  UndoIcon,
} from "~/components/copies/icons";
import PrintingPiles from "~/components/deck/PrintingPiles";
import { mutedText } from "~/components/home/styles";
import { api } from "~/utils/api";
import {
  copyLabel,
  fillSlot,
  groupSlots,
  openSlotCount,
  slotCounts,
  summaryLine,
  type Slot,
  type SlotCopy,
  type SlotGroup,
} from "~/utils/copies/slots";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import { isFeatureEnabled } from "~/utils/featureFlags";
import { type Finish } from "~/utils/price";
import { mutationErrorMessage } from "~/utils/toastMessages";
import { useSwipeDownToClose } from "~/utils/useSwipeDownToClose";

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
  /** Your own live deck: your copies get "Use it" and "Move here". */
  editable?: boolean;
  /** Runs after a copy moved, so the page behind can catch up. */
  onChanged?: () => void;
  /**
   * Today's one-tap add of the missing copies, kept here until the smart
   * adds land (step 4). Left out, there's no add button.
   */
  addMissing?: { to: string; adding: boolean; onAdd: () => void };
};

const BOARD_NAMES: Record<DeckBoard, string> = { commander: "Commander", main: "Main deck", side: "Sideboard" };

/** Below this the drawer is a bottom sheet (Tailwind's sm). */
const DRAWER_SHEET_QUERY = "(max-width: 639px)";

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

/** "Use it" on a free copy, "Move here" on one in another deck. Tall enough for a thumb. */
function PickButton({ copy, fromDeck, busy, onPick }: { copy: SlotCopy; fromDeck: string | null; busy: boolean; onPick: (copy: SlotCopy) => void }) {
  return (
    <button
      type="button"
      className="-my-1 min-h-[2.75rem] shrink-0 rounded-full border border-pink-600 px-3 text-sm font-semibold text-pink-600 transition hover:bg-pink-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-50 dark:border-pink-300 dark:text-pink-300 dark:hover:bg-gray-900 sm:min-h-[2rem]"
      aria-label={fromDeck ? `Move ${copyLabel(copy)} here from ${fromDeck}` : `Use ${copyLabel(copy)}`}
      disabled={busy}
      onClick={() => onPick(copy)}
    >
      {fromDeck ? "Move here" : "Use it"}
    </button>
  );
}

function SlotLine({ group, pick }: { group: SlotGroup; pick?: { busy: boolean; onPick: (copy: SlotCopy) => void } }) {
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
      what = "Not owned";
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
      <span className="flex shrink-0 items-center gap-2">
        <span className={`text-right font-semibold ${look.tone}`}>{where}</span>
        {pick && (slot.state === "proposed" || slot.state === "elsewhere") && (
          <PickButton
            copy={slot.copy}
            fromDeck={slot.state === "elsewhere" && !slot.proposed ? slot.deckName : null}
            busy={pick.busy}
            onPick={pick.onPick}
          />
        )}
      </span>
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
 * A free copy can go in with "Use it", and one in another deck with "Move
 * here" (step 3); each says so with Undo. A side panel on wide screens, a bottom sheet on phones;
 * it floats over the list, so nothing underneath moves.
 */
export default function CardDrawer({ deckId, card, onClose, editable = false, onChanged, addMissing }: CardDrawerProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Slides open, fans your versions out and swipes away on a phone (issue 207).
  const magic = isFeatureEnabled("magicDrawer");
  const swipeRef = useSwipeDownToClose(onClose, DRAWER_SHEET_QUERY);
  const drawerRef = useCallback(
    (el: HTMLDivElement | null) => {
      panelRef.current = el;
      if (magic) swipeRef(el);
    },
    [magic, swipeRef],
  );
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

  const utils = api.useUtils();
  // The last move, on one line with an Undo.
  const [moved, setMoved] = useState<{ text: string; actionId?: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const settled = () => {
    onChanged?.();
    return utils.copies.invalidate();
  };
  const pickCopy = api.copies.useCopy.useMutation({
    // The copy shows in the deck on the tap; the refetch confirms it.
    onMutate: async ({ copyId, replaceId }) => {
      setFailed(null);
      await utils.copies.card.cancel(input);
      const before = utils.copies.card.getData(input);
      if (!before) return { before };
      const slot = before.slots.find((item) => "copy" in item && item.copy.copyId === copyId);
      const copy = slot && "copy" in slot ? slot.copy : before.otherCopies.find((other) => other.copyId === copyId);
      const filled = copy && fillSlot(before.slots, copy, replaceId);
      if (!filled) return { before };
      utils.copies.card.setData(input, {
        ...before,
        slots: filled,
        counts: slotCounts(filled),
        otherCopies: before.otherCopies.filter((other) => other.copyId !== copyId),
      });
      return { before };
    },
    onSuccess: ({ actionId, used, fromDeck, replaced }) => {
      const went = fromDeck ? `Moved your ${used} here from ${fromDeck}.` : `Put your ${used} in this deck.`;
      setMoved({ actionId, text: replaced ? `${went} Your ${replaced} is back in your collection.` : went });
    },
    onError: (error, _input, context) => {
      if (context?.before) utils.copies.card.setData(input, context.before);
      setMoved(null);
      setFailed(mutationErrorMessage("move that copy", error));
    },
    onSettled: settled,
  });
  const undoMove = api.copies.undoMove.useMutation({
    onSuccess: ({ moved: count }) =>
      setMoved({ text: count > 0 ? "Put it back where it was." : "That copy has moved since, so it stays put." }),
    onError: (error) => setFailed(mutationErrorMessage("undo that", error)),
    onSettled: settled,
  });
  const busy = pickCopy.isLoading || undoMove.isLoading;
  const onPick = (copy: SlotCopy) => pickCopy.mutate({ ...input, copyId: copy.copyId });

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
  const canPick = editable && data !== undefined && openSlotCount(data.slots) > 0;
  const panel = (
    <div
      ref={drawerRef}
      role="dialog"
      aria-label={`Manage: ${card.name}`}
      tabIndex={-1}
      data-testid="card-drawer"
      className={`${magic ? "overscroll-contain motion-safe:animate-drawer-up sm:motion-safe:animate-drawer-side " : ""}fixed inset-x-0 bottom-0 z-[60] flex max-h-[80vh] flex-col gap-4 overflow-y-auto rounded-t-2xl border border-gray-200 bg-white p-4 text-gray-900 shadow-2xl focus:outline-none dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-96 sm:rounded-none sm:rounded-l-2xl`}
    >
      <div aria-hidden="true" className="mx-auto h-1 w-10 shrink-0 rounded-full bg-gray-300 dark:bg-gray-700 sm:hidden" />
      <div className="flex items-start gap-3">
        <span className="relative block aspect-[488/680] w-16 shrink-0 overflow-hidden rounded-md bg-gray-100 shadow-sm dark:bg-gray-900">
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
          {magic && (
            <PrintingPiles
              name={data.name}
              slots={data.slots}
              otherCopies={data.otherCopies}
              exactCardId={data.exactPrinting ? data.cardId : null}
              busy={busy}
              onPick={
                editable
                  ? ({ copy, replace }) => pickCopy.mutate({ ...input, copyId: copy.copyId, replaceId: replace?.copyId })
                  : undefined
              }
            />
          )}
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
                <SlotLine key={index} group={group} pick={canPick ? { busy, onPick } : undefined} />
              ))}
            </ul>
          </section>

          {(moved ?? failed) && (
            <p
              role={failed ? "alert" : "status"}
              data-testid="drawer-moved"
              className={`flex items-center justify-between gap-3 text-sm ${failed ? "text-red-600 dark:text-red-400" : ""}`}
            >
              <span>{failed ?? moved?.text}</span>
              {!failed && moved?.actionId && (
                <button
                  type="button"
                  className="min-h-[2.75rem] shrink-0 px-2 font-semibold text-pink-600 underline disabled:opacity-50 dark:text-pink-300 sm:min-h-[2rem]"
                  disabled={busy}
                  onClick={() => moved.actionId && undoMove.mutate({ actionId: moved.actionId })}
                >
                  Undo
                </button>
              )}
            </p>
          )}

          {!magic && data.otherCopies.length > 0 && (
            <section aria-label="Your other copies" className="flex flex-col gap-1.5">
              <h3 className={sectionHeading}>Your other copies</h3>
              <ul className="flex flex-col gap-1.5" data-testid="drawer-other-copies">
                {data.otherCopies.map((copy) => (
                  <li key={copy.copyId} className={line}>
                    <span className="flex min-w-0 items-center gap-2">
                      {copy.where.kind === "free" ? <CollectionIcon /> : <DeckIcon />}
                      {copyLabel(copy)}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={`text-right ${mutedText}`}>
                        {copy.where.kind === "free"
                          ? copy.collectionName
                          : copy.where.proposed
                            ? `Going to ${copy.where.deckName}`
                            : `In ${copy.where.deckName}`}
                      </span>
                      {canPick && (!data.exactPrinting || copy.cardId === data.cardId) && (
                        <PickButton
                          copy={copy}
                          fromDeck={copy.where.kind === "deck" && !copy.where.proposed ? copy.where.deckName : null}
                          busy={busy}
                          onPick={onPick}
                        />
                      )}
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
  );

  return createPortal(panel, document.body);
}
