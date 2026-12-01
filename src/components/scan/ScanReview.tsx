"use client";

import Image from "next/image";
import { useState } from "react";
import Button from "~/components/Button";
import { foilChoice, type StagedCard } from "~/utils/scan/stagedScans";
import type { ScanCollection } from "~/utils/scan/useScanCollection";
import { OptionPicks } from "./DeckRun";

/**
 * The review list on /scan (with the scanReview flag): every card scanned
 * waits here until Add all. Guesses are marked and can be fixed, each card
 * has a foil toggle (and a commander toggle when a deck run scanned it), and
 * any card can come off.
 */
export default function ScanReview({ scan }: { scan: ScanCollection }) {
  const { staged, stagedDecks, committed, addingAll, addAllError } = scan;
  const guesses = staged.filter((card) => card.guess).length;
  const target = scan.collectionName;
  const deckName = (key: string | undefined) => stagedDecks.find((deck) => deck.key === key)?.name ?? null;

  if (staged.length === 0 && committed.length === 0) return null;

  return (
    <section aria-label="Review scans" className="flex flex-col gap-3 rounded-lg border border-gray-700 p-4">
      {committed.length > 0 && (
        <p className="text-sm text-green-400" data-testid="scan-review-committed">
          Added {committed.length} {committed.length === 1 ? "card" : "cards"} this session.
        </p>
      )}
      {staged.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">
              To add: {staged.length} {staged.length === 1 ? "card" : "cards"}
              {guesses > 0 && (
                <span className="ml-2 text-sm font-normal text-yellow-400">
                  ({guesses} {guesses === 1 ? "guess" : "guesses"} to check)
                </span>
              )}
            </h2>
            <Button
              type="button"
              onClick={() => void scan.addAll()}
              disabled={addingAll || !target}
              data-testid="scan-review-add-all"
            >
              {addingAll ? "Adding..." : target ? `Add all to ${target}` : "Add all"}
            </Button>
          </div>
          {addAllError && (
            <p role="alert" className="text-sm text-red-400">
              Couldn&apos;t add them all: {addAllError}. The rest are still here, so try again.
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {[...staged].reverse().map((card) => (
              <ReviewRow
                key={card.key}
                card={card}
                deckName={deckName(card.deckKey)}
                disabled={addingAll}
                scan={scan}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ReviewRow({
  card,
  deckName,
  disabled,
  scan,
}: {
  card: StagedCard;
  deckName: string | null;
  disabled: boolean;
  scan: ScanCollection;
}) {
  const [fixing, setFixing] = useState(false);
  const foil = foilChoice(card);
  const shiny = foil !== null && card.finish === foil.shiny;
  const others = card.guess?.options.filter((option) => option.id !== card.cardId) ?? [];

  return (
    <li className="flex flex-col gap-2 rounded border border-gray-800 p-2" data-testid="scan-review-row">
      <div className="flex items-center gap-3">
        {card.imageUrl && (
          <Image src={card.imageUrl} alt="" width={40} height={56} unoptimized className="h-auto w-10 rounded" />
        )}
        <div className="flex min-w-0 flex-1 flex-col text-sm">
          <span className="font-semibold">
            {card.name}
            {card.guess && (
              <span className="ml-2 rounded bg-yellow-900 px-1 text-xs font-normal text-yellow-200">
                {card.guess.tier === "prettySure" ? "Pretty sure" : "Best guess"}
              </span>
            )}
          </span>
          {card.detail && <span className="text-gray-400">{card.detail}</span>}
          {deckName && (
            <span className="text-gray-400">
              {card.board === "commander" ? "Commander of" : "For"} {deckName}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {foil && (
          <button
            type="button"
            aria-pressed={shiny}
            disabled={disabled}
            onClick={() => scan.setFinish(card.key, shiny ? foil.plain : foil.shiny)}
            className={`rounded border px-2 py-1 ${shiny ? "border-yellow-400 text-yellow-300" : "border-gray-700"}`}
          >
            {foil.shiny === "etched" ? "Etched" : "Foil"}
          </button>
        )}
        {card.deckKey && (
          <button
            type="button"
            aria-pressed={card.board === "commander"}
            disabled={disabled}
            onClick={() => scan.setCommander(card.key, card.board !== "commander")}
            className={`rounded border px-2 py-1 ${
              card.board === "commander" ? "border-green-500 text-green-300" : "border-gray-700"
            }`}
          >
            Commander
          </button>
        )}
        {others.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setFixing((open) => !open)}
            className="rounded border border-gray-700 px-2 py-1"
          >
            {fixing ? "Keep it" : "Wrong card?"}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => scan.unstage(card.key)}
          className="rounded border border-gray-700 px-2 py-1 text-red-300"
        >
          Remove
        </button>
      </div>
      {fixing && others.length > 0 && (
        <>
          <p className="text-sm text-gray-400">Tap the right one:</p>
          <OptionPicks
            options={others}
            disabled={disabled}
            onPick={(option) => {
              scan.swapStaged(card.key, option);
              setFixing(false);
            }}
          />
        </>
      )}
    </li>
  );
}
