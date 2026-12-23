"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { iconButton } from "~/components/collection/ui";
import { mutedText } from "~/components/home/styles";
import { finishLabel, type Finish } from "~/utils/price";
import { useSwipeDownToClose } from "~/utils/useSwipeDownToClose";

/** Below this the menu is a bottom drawer instead of buttons around the pill (Tailwind's sm). */
export const DRAWER_QUERY = "(max-width: 639px)";

export type CountMenuCard = {
  cardId: string;
  name: string;
  /** The printing's finish the deck runs, which is the one the buttons change. */
  finish: Finish;
  /** Copies the deck is short of; 0 when you own enough. */
  need: number;
};

export type CountMenuProps = {
  card: CountMenuCard;
  /** Copies of this exact printing and finish in the picked collection; undefined while it loads. */
  inTarget: number | undefined;
  /** The picked collection's name, for the labels. */
  where: string;
  busy: boolean;
  onAdd: (quantity: number) => void;
  /**
   * Takes one copy (or, with all, every copy) of this printing out of the
   * picked collection. Resolves to an undo when it worked.
   */
  onRemove: (all: boolean) => Promise<(() => Promise<void>) | undefined>;
  /** The pill's own look, and what it says ("own 1 of 4"). */
  className: string;
  children: ReactNode;
  /** A label for the pill when its text alone doesn't name the card. */
  pillLabel?: string;
};

const ringButton = `${iconButton} h-9 min-w-9 w-auto px-2 text-sm bg-white dark:bg-gray-950`;
const drawerButton =
  "flex-1 rounded-full border border-gray-300 px-3 py-2.5 text-sm font-semibold transition hover:border-pink-500 hover:text-pink-600 disabled:opacity-40 dark:border-gray-600 dark:hover:text-pink-300";

/**
 * The deck card's count pill, as a menu (issue 206, step 1). Tap "own 1 of 4"
 * and four buttons open around it: top +3 completes the set, left -1, right
 * +1, bottom remove. On a phone the same tap opens a bottom drawer with the
 * same four. Every button changes the picked collection's copies of the deck
 * card's exact printing and finish, never the deck itself.
 */
export default function CountMenu({
  card,
  inTarget,
  where,
  busy,
  onAdd,
  onRemove,
  className,
  children,
  pillLabel,
}: CountMenuProps) {
  const [open, setOpen] = useState<"ring" | "drawer" | null>(null);
  const [undo, setUndo] = useState<{ text: string; run: () => Promise<void> } | null>(null);
  const [working, setWorking] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const drawerRef = useSwipeDownToClose(() => setOpen(null));

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (open === "ring" && ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const { name, need } = card;
  const disabled = busy || working;
  const none = !inTarget;
  const printing = finishLabel(card.finish);
  const status =
    inTarget === undefined
      ? `Checking ${where}...`
      : inTarget === 0
        ? `None of this printing (${printing.toLowerCase()}) in ${where} yet.`
        : `${inTarget} of this printing (${printing.toLowerCase()}) in ${where}.`;

  async function remove(all: boolean) {
    setWorking(true);
    try {
      const run = await onRemove(all);
      const count = all ? (inTarget ?? 0) : 1;
      setUndo(run ? { text: `Took ${count} out.`, run } : null);
    } finally {
      setWorking(false);
    }
  }

  async function runUndo() {
    if (!undo) return;
    setWorking(true);
    try {
      await undo.run();
      setUndo(null);
    } finally {
      setWorking(false);
    }
  }

  /** One of the four buttons, in the ring's or the drawer's look. */
  function action(kind: "complete" | "minus" | "plus" | "remove", look: string) {
    switch (kind) {
      case "complete":
        return need > 0 ? (
          <button
            type="button"
            className={look}
            disabled={disabled}
            aria-label={`Add ${need} ${name} to ${where}`}
            title="Complete the set"
            onClick={() => onAdd(need)}
          >
            +{need}
          </button>
        ) : null;
      case "minus":
        return (
          <button
            type="button"
            className={look}
            disabled={disabled || none}
            aria-label={`Take one ${name} out of ${where}`}
            title={none ? `None of this printing in ${where}` : `Take one out of ${where}`}
            onClick={() => void remove(false)}
          >
            -1
          </button>
        );
      case "plus":
        return (
          <button
            type="button"
            className={look}
            disabled={disabled}
            aria-label={need > 0 ? `Add just one ${name} to ${where}` : `Add another ${name} to ${where}`}
            title={`Add one to ${where}`}
            onClick={() => onAdd(1)}
          >
            +1
          </button>
        );
      case "remove":
        return (
          <button
            type="button"
            className={look}
            disabled={disabled || none}
            aria-label={`Remove every ${name} from ${where}`}
            title={none ? `None of this printing in ${where}` : `Remove all ${inTarget} from ${where}`}
            onClick={() => void remove(true)}
          >
            remove
          </button>
        );
    }
  }
  const pinkRing = `${ringButton} border-pink-500 text-pink-600 dark:text-pink-300`;
  const pinkDrawer = `${drawerButton} border-pink-500 text-pink-600 dark:text-pink-300`;

  const footer = (
    <span className={`text-xs ${mutedText}`} role="status">
      {undo ? (
        <>
          {undo.text}{" "}
          <button
            type="button"
            className="font-semibold text-pink-600 underline dark:text-pink-300"
            disabled={disabled}
            onClick={() => void runUndo()}
          >
            Undo
          </button>
        </>
      ) : (
        status
      )}
    </span>
  );

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        className={className}
        aria-label={pillLabel ? `${pillLabel}. Your ${name} copies` : `Your ${name} copies`}
        aria-haspopup="dialog"
        aria-expanded={open !== null}
        onClick={() => {
          if (open) {
            setOpen(null);
            return;
          }
          const phone = typeof window.matchMedia === "function" && window.matchMedia(DRAWER_QUERY).matches;
          setUndo(null);
          setOpen(phone ? "drawer" : "ring");
        }}
      >
        {children}
      </button>
      {open === "ring" && (
        // Centered on the pill: +N above, -1 left, +1 right, remove below.
        <span
          role="dialog"
          aria-label={`Your ${name} copies`}
          className="absolute left-1/2 top-1/2 z-40 grid w-60 -translate-x-1/2 -translate-y-1/2 grid-cols-3 items-center justify-items-center gap-1 rounded-2xl border border-gray-200 bg-white/95 p-1.5 shadow-lg dark:border-gray-800 dark:bg-gray-950/95"
        >
          <span />
          {action("complete", pinkRing) ?? <span />}
          <span />
          {action("minus", ringButton)}
          <button
            type="button"
            className={className}
            aria-label={`Close your ${name} copies`}
            onClick={() => setOpen(null)}
          >
            {children}
          </button>
          {action("plus", ringButton)}
          <span />
          {action("remove", ringButton)}
          <span />
          {/* A fixed width, so the buttons don't shift when this line changes. */}
          <span className="col-span-3 min-h-8 text-center">{footer}</span>
        </span>
      )}
      {open === "drawer" && (
        <span
          className="fixed inset-0 z-50 flex items-end bg-gray-950/60"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(null);
          }}
        >
          <span
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Your ${name} copies`}
            className="flex w-full flex-col gap-3 rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-left shadow-2xl dark:bg-gray-950"
          >
            <span className="mx-auto h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-700" aria-hidden="true" />
            <span className="flex items-start justify-between gap-3">
              <span className="flex flex-col">
                <span className="text-base font-semibold">{name}</span>
                <span className={`text-sm ${mutedText}`}>
                  {printing}
                  {need > 0 ? ` · short ${need}` : ""}
                </span>
              </span>
              <button
                type="button"
                className={`${iconButton} shrink-0`}
                aria-label={`Close your ${name} copies`}
                onClick={() => setOpen(null)}
              >
                ×
              </button>
            </span>
            {footer}
            <span className="flex gap-2">
              {action("complete", pinkDrawer)}
              {action("minus", drawerButton)}
              {action("plus", drawerButton)}
              {action("remove", drawerButton)}
            </span>
          </span>
        </span>
      )}
    </span>
  );
}
