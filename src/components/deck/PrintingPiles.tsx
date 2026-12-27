"use client";

import Image from "next/image";
import { useState, type CSSProperties } from "react";

import { mutedText } from "~/components/home/styles";
import { pickFromPile, pileCopies, pileLine, type PilePick, type Where } from "~/utils/copies/piles";
import { copyLabel, type Slot, type SlotCopy } from "~/utils/copies/slots";
import { formatUsd } from "~/utils/price";

type PrintingPilesProps = {
  name: string;
  slots: Slot[];
  otherCopies: (SlotCopy & { where: Where })[];
  /** The deck card wants this printing only. */
  exactCardId: string | null;
  busy: boolean;
  /** Left out when the deck isn't yours to change. */
  onPick?: (pick: PilePick) => void;
};

/** How far a card in the fan leans, in degrees. */
const LEAN = 5;
/** Later cards start later, up to a point, so a big fan still settles quickly. */
const dealDelay = (index: number) => `${120 + Math.min(index, 8) * 45}ms`;

function pickWords({ fromDeck, replace }: PilePick): string {
  if (replace) return `Swap in for ${copyLabel(replace)}${fromDeck ? `, from ${fromDeck}` : ""}`;
  return fromDeck ? `Move here from ${fromDeck}` : "Put in this deck";
}

/**
 * Every version of the card you own, fanned out like a hand of cards (issue
 * 207): one card per printing and finish. Tap one to see where its copies are
 * and put it in the deck. The cards slide in and settle, unless your device
 * asks for less motion.
 */
export default function PrintingPiles({ name, slots, otherCopies, exactCardId, busy, onPick }: PrintingPilesProps) {
  const piles = pileCopies(slots, otherCopies);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const picked = piles.find((pile) => pile.key === pickedKey) ?? piles[0];
  if (!picked) return null;

  const { copy } = picked.copies[0]!;
  const allowed = exactCardId === null || copy.cardId === exactCardId;
  const pick = onPick && allowed ? pickFromPile(picked, slots) : null;
  const middle = (piles.length - 1) / 2;

  return (
    <section aria-label="Your versions" className="flex flex-col gap-2">
      {/* Room above for the lifted card, and at the sides for the lean. */}
      <div className="-mx-4 overflow-x-auto overflow-y-hidden px-6 pb-3 pt-6">
        <ul className="mx-auto flex w-max" data-testid="drawer-piles">
          {piles.map((pile, index) => {
            const on = pile.key === picked.key;
            const lead = pile.copies[0]!.copy;
            const lean = Math.max(-2, Math.min(2, index - middle)) * LEAN;
            const style: CSSProperties = {
              transform: on ? "translateY(-0.75rem)" : `translateY(${Math.abs(lean) / 2}px) rotate(${lean}deg)`,
            };
            return (
              <li
                key={pile.key}
                className={`relative w-24 shrink-0 motion-safe:animate-card-deal ${index > 0 ? "-ml-10" : ""} ${on ? "z-10" : ""}`}
                style={{ animationDelay: dealDelay(index) }}
              >
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${pile.label}, ${pileLine(pile)}`}
                  onClick={() => setPickedKey(pile.key)}
                  style={style}
                  className={`relative block aspect-[488/680] w-full rounded-md bg-gray-100 shadow-lg transition-transform duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500 motion-reduce:transition-none dark:bg-gray-900 ${
                    on ? "ring-2 ring-pink-500" : ""
                  }`}
                >
                  {lead.image ? (
                    <Image src={lead.image} alt="" fill sizes="96px" className="rounded-md object-cover" unoptimized />
                  ) : (
                    <span className="flex h-full items-center justify-center p-1 text-center text-xs">{name}</span>
                  )}
                  {pile.copies.length > 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1.5 -top-1.5 rounded-full bg-pink-600 px-1.5 text-xs font-semibold leading-5 text-white shadow"
                    >
                      ×{pile.copies.length}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex min-h-[3rem] items-center justify-between gap-3" aria-live="polite" data-testid="drawer-pile">
        <div className="min-w-0 text-sm">
          <p className="font-semibold">
            {picked.label}
            {copy.priceCents != null && <span className={`font-normal ${mutedText}`}> · {formatUsd(copy.priceCents)}</span>}
          </p>
          <p className={mutedText}>{allowed ? pileLine(picked) : `${pileLine(picked)}. This deck wants its exact printing.`}</p>
        </div>
        {pick && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onPick?.(pick)}
            className="min-h-[2.75rem] shrink-0 rounded-full bg-pink-600 px-4 text-sm font-semibold text-white transition hover:bg-pink-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-50 sm:min-h-[2.25rem]"
          >
            {pickWords(pick)}
          </button>
        )}
      </div>
    </section>
  );
}
