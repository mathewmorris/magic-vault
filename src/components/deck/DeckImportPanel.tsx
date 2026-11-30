"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { iconButton } from "~/components/collection/ui";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import { api, type RouterOutputs } from "~/utils/api";
import { type DeckBoard } from "~/utils/deck/checkDeck";
import { MAX_IMPORT_TEXT_LENGTH } from "~/utils/import/types";

type Preview = RouterOutputs["deck"]["previewImport"];
type MatchedLine = Preview["matched"][number];
type Mode = "add" | "replace";

export type DeckImportSummary = { cards: number; entries: number };

type DeckImportPanelProps = {
  deckId: string;
  onClose: () => void;
  onImported: (summary: DeckImportSummary) => void;
};

const BOARDS: { board: DeckBoard; label: string }[] = [
  { board: "commander", label: "Commander" },
  { board: "main", label: "Main deck" },
  { board: "side", label: "Sideboard" },
];

const MODES: { mode: Mode; label: string; hint: string }[] = [
  { mode: "add", label: "Add to this deck", hint: "Keeps what's here and adds the list on top." },
  { mode: "replace", label: "Replace this deck", hint: "Clears the deck first, then puts the list in." },
];

const SITES: { name: string; steps: string }[] = [
  { name: "Moxfield", steps: "Open the deck, pick Export, then Copy for MTGA or Copy plain text." },
  { name: "Archidekt", steps: "Open the deck, pick Export, choose Text, then copy it." },
  { name: "MTG Arena", steps: "In Decks, pick the deck, then Export. It lands on your clipboard." },
  { name: "MTGO", steps: "Right-click the deck, export it as a .txt file, and paste what's inside." },
  { name: "Anything else", steps: "One card per line, like 1 Sol Ring or 1 Sol Ring (C21) 263." },
];

const PLACEHOLDER = [
  "Commander",
  "1 Ragavan, Nimble Pilferer",
  "",
  "Deck",
  "1 Sol Ring (C21) 263",
  "1 Lightning Bolt",
  "",
  "Sideboard",
  "2 Duress",
].join("\n");

const cardsLabel = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;

const printingLabel = ({ set, collectorNumber }: MatchedLine["card"]) =>
  [set?.toUpperCase(), collectorNumber].filter(Boolean).join(" ");

const textArea =
  "min-h-[12rem] w-full rounded-xl border border-gray-300 bg-white p-3 font-mono text-sm text-gray-900 placeholder:text-gray-500 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-300 dark:border-gray-700 dark:bg-gray-950 dark:text-white dark:placeholder:text-gray-500";

/** Where to copy a deck list from on each site. */
function DeckImportHelp() {
  return (
    <details className="rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
      <summary className="cursor-pointer font-semibold">Where do I get the list?</summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        {SITES.map((site) => (
          <li key={site.name}>
            <span className="font-semibold">{site.name}:</span> <span className={mutedText}>{site.steps}</span>
          </li>
        ))}
      </ul>
      <p className={`mt-2 ${mutedText}`}>
        Headers like Commander, Deck and Sideboard put cards on the right board. A Moxfield or Archidekt CSV works too.
        Lines with only a name get the cheapest printing we know about.
      </p>
    </details>
  );
}

function BoardTable({ label, lines }: { label: string; lines: MatchedLine[] }) {
  const total = lines.reduce((sum, line) => sum + line.count, 0);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-semibold">
        {label} <span className={`text-sm font-normal ${mutedText}`}>({total})</span>
      </h3>
      <table className="w-full text-left text-sm">
        <thead className="sr-only">
          <tr>
            <th scope="col">Card</th>
            <th scope="col">Count</th>
            <th scope="col">Printing</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {lines.map((line) => (
            <tr key={line.lineNumber}>
              <td className="py-1.5 pr-3">
                <div className="flex items-center gap-3">
                  {line.card.image ? (
                    <Image src={line.card.image} width={35} height={49} alt="" className="rounded" />
                  ) : (
                    <div className="h-[49px] w-[35px] shrink-0 rounded bg-gray-200 dark:bg-gray-800" aria-hidden />
                  )}
                  <div className="flex min-w-0 flex-col">
                    <a
                      href={line.card.scryfallUri}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate font-medium hover:text-pink-600 hover:underline dark:hover:text-pink-300"
                    >
                      {line.card.name}
                    </a>
                    {line.note && <span className="text-xs text-amber-700 dark:text-amber-400">{line.note}</span>}
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums">&times; {line.count}</td>
              <td className={`whitespace-nowrap py-1.5 text-xs ${mutedText}`}>{printingLabel(line.card)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Pasting a deck list, checking what each line matched and which board it
 * lands on, then adding it to the deck (or swapping the deck for it).
 */
export default function DeckImportPanel({ deckId, onClose, onImported }: DeckImportPanelProps) {
  const id = useId();
  const utils = api.useUtils();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("add");
  const [reviewing, setReviewing] = useState(false);

  const preview = api.deck.previewImport.useMutation({ onSuccess: () => setReviewing(true) });
  const apply = api.deck.applyImport.useMutation({
    onSuccess: async (summary) => {
      await utils.deck.invalidate();
      onImported(summary);
    },
  });

  const tooLong = text.length > MAX_IMPORT_TEXT_LENGTH;
  const result = reviewing ? preview.data : undefined;

  const header = (title: string) => (
    <div className="flex items-start justify-between gap-2">
      <h2 className="text-xl font-semibold">{title}</h2>
      <button type="button" className={iconButton} aria-label="Close import" onClick={onClose}>
        &times;
      </button>
    </div>
  );

  if (result) {
    const total = result.matched.reduce((sum, line) => sum + line.count, 0);
    const replacing = mode === "replace";

    return (
      <section className={`${panel} flex flex-col gap-4`} aria-label="Import a deck list">
        {header("Check the import")}
        <p className={`text-sm ${mutedText}`}>
          {result.matched.length} {result.matched.length === 1 ? "line" : "lines"} matched
          {result.unmatched.length > 0 ? `, ${result.unmatched.length} didn't` : ""}.{" "}
          {replacing ? "This replaces everything in the deck." : "These go on top of what's in the deck."}
        </p>

        {result.unmatched.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700/70 dark:bg-amber-950/40">
            <h3 className="font-semibold text-amber-900 dark:text-amber-200">
              {result.unmatched.length === 1 ? "This line won't come in" : "These lines won't come in"}
            </h3>
            <ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto text-sm">
              {result.unmatched.map((line) => (
                <li key={line.lineNumber} className="flex flex-col">
                  <code className="break-all text-gray-900 dark:text-gray-100">
                    Line {line.lineNumber}: {line.raw.trim()}
                  </code>
                  <span className="text-amber-800 dark:text-amber-300">{line.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {result.matched.length > 0 && (
          <div className="flex max-h-[28rem] flex-col gap-4 overflow-y-auto pr-1">
            {BOARDS.map(({ board, label }) => {
              const lines = result.matched.filter((line) => line.board === board);
              return lines.length > 0 ? <BoardTable key={board} label={label} lines={lines} /> : null;
            })}
          </div>
        )}

        {replacing && total > 0 && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Every card already in this deck comes out first.
          </p>
        )}

        {apply.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            Couldn&apos;t import the list: {apply.error.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`${primaryAction} disabled:opacity-50`}
            disabled={total === 0 || apply.isLoading}
            onClick={() => apply.mutate({ deckId, text, mode })}
          >
            {apply.isLoading ? "Importing..." : total === 0 ? "Nothing to import" : `Import ${cardsLabel(total)}`}
          </button>
          <button type="button" className={secondaryAction} disabled={apply.isLoading} onClick={() => setReviewing(false)}>
            Back
          </button>
          <button type="button" className={secondaryAction} disabled={apply.isLoading} onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={`${panel} flex flex-col gap-4`} aria-label="Import a deck list">
      {header("Paste a deck list")}
      <p className={`text-sm ${mutedText}`}>
        Drop in a list from Moxfield, Archidekt, Arena or MTGO. You get to check every match before the deck changes.
      </p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-list`} className="text-sm font-semibold">
          Deck list
        </label>
        <textarea
          id={`${id}-list`}
          className={textArea}
          placeholder={PLACEHOLDER}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      <DeckImportHelp />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">What about the cards already here?</legend>
        {MODES.map((option) => (
          <label key={option.mode} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-mode`}
              value={option.mode}
              checked={mode === option.mode}
              onChange={() => setMode(option.mode)}
              className="mt-0.5 accent-pink-600"
            />
            <span>
              <span className="font-medium">{option.label}</span>{" "}
              <span className={mutedText}>{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {tooLong && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          That&apos;s too much text for one import (the limit is about 1 MB).
        </p>
      )}
      {preview.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {preview.error.message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${primaryAction} disabled:opacity-50`}
          disabled={text.trim() === "" || tooLong || preview.isLoading}
          onClick={() => preview.mutate({ deckId, text })}
        >
          {preview.isLoading ? "Matching cards..." : "Preview"}
        </button>
        <button type="button" className={secondaryAction} disabled={preview.isLoading} onClick={onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}
