"use client";

/**
 * Deck run: scan a whole deck against the clock (issue 124). Pick a deck (a
 * new one, named for today, or one you have), start, and scan card after
 * card. While it runs it shows only what reads at a glance: time and pace,
 * cards and value. Every copy added goes into your collection as always and
 * into the deck's main board too.
 *
 * Sure scans add themselves (even with "Auto add when sure" off). A card it
 * never got sure of in its looks is judged again against looser bars
 * (runVerdict in ~/utils/recognition/scanLoop): a good guess goes in anyway,
 * marked as a guess with a one-tap fix; anything else goes in a "check
 * later" pile, marked when it had no idea at all. The end screen has the
 * rest: pips, curve, artists, the priciest card, guesses, the pile, and
 * picking the commander.
 *
 * With review on (the scanReview flag), the run's cards wait in the review
 * list with everything else scanned: a new deck is only made, and cards only
 * go into it, at Add all. Guesses and the commander are sorted out there.
 *
 * AiScanner owns the run (it decides what's a guess and what goes in the
 * pile); this is the panel. The numbers come from ~/utils/scan/deckRun.
 */

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Button from "~/components/Button";
import { selectInput, textInput } from "~/components/collection/ui";
import DeckName, { validateDeckName } from "~/components/deck/DeckName";
import { api } from "~/utils/api";
import { formatUsd } from "~/utils/price";
import {
  DECK_RUN_GOAL_MS,
  DECK_RUN_TARGET,
  deckRunStats,
  defaultRunDeckName,
  formatDuration,
  type DeckRunStats,
  type Pips,
  type RunAdd,
  type RunCardInfo,
} from "~/utils/scan/deckRun";
import { useRunDeckSync } from "~/utils/scan/useRunDeckSync";
import { newStagedKey } from "~/utils/scan/stagedScans";
import type { GuessTier } from "~/utils/recognition/scanLoop";
import type { MatchOption } from "./ScanMatches";

/** A card the scanner wasn't sure about, kept with what it might be. */
export type CheckLaterItem = {
  /** The scan it came from. */
  id: number;
  /** The name read off the card, if any. */
  ocrName: string | null;
  /** Best guesses first. */
  options: MatchOption[];
  /** Under the no idea bar: its picks are long shots. */
  noIdea?: boolean;
};

/** A card added on a good guess (not sure), with what else it might be. */
export type GuessItem = {
  /** The scan it came from. */
  id: number;
  ocrName: string | null;
  /** What went in. */
  option: MatchOption;
  /** The other candidates, best first. */
  options: MatchOption[];
  /** Pretty sure (every look picked it) or a best guess. */
  tier?: GuessTier;
  /** Swapped for one of the others. */
  fixed?: boolean;
  /** A fix is on its way. */
  busy?: boolean;
};

/**
 * The deck a run builds. With review on a new deck has no id yet: Add all
 * makes it. key tells the review list which run a card came from.
 */
export type RunDeck = { key: string; id: string | null; name: string };

export type DeckRunState = {
  phase: "running" | "done";
  startedAt: number;
  /** When Finish was pressed. */
  endedAt: number | null;
  /** Each copy added since the start (Undo takes it off). */
  adds: RunAdd[];
  checkLater: CheckLaterItem[];
  guesses: GuessItem[];
  deck: RunDeck;
};

/** How many guesses each "check later" card offers. */
const CHECK_LATER_OPTIONS = 4;

const NO_ADDS: RunAdd[] = [];

const PIP_COLOURS: { key: keyof Pips; label: string }[] = [
  { key: "W", label: "White" },
  { key: "U", label: "Blue" },
  { key: "B", label: "Black" },
  { key: "R", label: "Red" },
  { key: "G", label: "Green" },
];

const CURVE_LABELS = ["0", "1", "2", "3", "4", "5", "6+"];

type Props = {
  run: DeckRunState | null;
  /** Cards can be added (signed in, with a collection). */
  canAdd: boolean;
  collectionName: string | null;
  onStart: (deck: RunDeck) => void;
  onFinish: () => void;
  /** Close the end screen. */
  onClose: () => void;
  onPick: (itemId: number, option: MatchOption) => void;
  onSkip: (itemId: number) => void;
  /** Swap a guess for another candidate, or (null) take it out and put it in the pile. */
  onFixGuess: (itemId: number, option: MatchOption | null) => void;
  onDeckRenamed: (name: string) => void;
  /** Cards wait in the review list (the scanReview flag). */
  review?: boolean;
};

export default function DeckRun({
  run,
  canAdd,
  collectionName,
  onStart,
  onFinish,
  onClose,
  onPick,
  onSkip,
  onFixGuess,
  onDeckRenamed,
  review = false,
}: Props) {
  const [now, setNow] = useState(() => Date.now());
  const running = run?.phase === "running";

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  // With review on nothing goes into the deck until Add all.
  const deckSync = useRunDeckSync(review ? null : (run?.deck.id ?? null), run?.adds ?? NO_ADDS);

  const ids = useMemo(() => [...new Set(run?.adds.map((add) => add.cardId) ?? [])], [run?.adds]);
  const cardsQuery = api.scan.runCards.useQuery(
    { ids },
    { enabled: run !== null && ids.length > 0, keepPreviousData: true, staleTime: Infinity },
  );
  const cards = useMemo(
    () => new Map<string, RunCardInfo>((cardsQuery.data ?? []).map((card) => [card.id, card])),
    [cardsQuery.data],
  );

  if (!run) {
    return (
      <section
        aria-label="Deck run"
        data-testid="deck-run"
        className="flex flex-col gap-2 rounded-lg border border-gray-700 p-4 text-sm"
      >
        <div>
          <h2 className="font-semibold">Deck run</h2>
          <p className="text-gray-400">
            Scan a whole deck against the clock and it builds the deck as you go. Sure cards add themselves, good
            guesses go in marked so you can fix them, and the rest go in a check later pile so you keep going.
          </p>
        </div>
        {canAdd ? <StartRun onStart={onStart} review={review} /> : <SignedOutStart />}
      </section>
    );
  }

  const stats = deckRunStats(run.adds, cards, run.startedAt, run.endedAt ?? now);
  const syncNote = deckSync.error ? (
    <p className="text-sm text-red-400" data-testid="deck-run-sync-error">
      Couldn&apos;t update {run.deck.name}: {deckSync.error}. It tries again on the next card.
    </p>
  ) : null;

  if (running) {
    const lastGuess = [...run.guesses].reverse().find((guess) => !guess.fixed);
    return (
      <section
        aria-label="Deck run"
        data-testid="deck-run"
        className="flex flex-col gap-3 rounded-lg border border-green-700 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Deck run into {run.deck.name}</h2>
          <Button type="button" onClick={onFinish}>
            Finish
          </Button>
        </div>
        <LiveNumbers stats={stats} />
        {lastGuess && !review && (
          <ul data-testid="deck-run-last-guess">
            <GuessRow item={lastGuess} canAdd={canAdd} onFix={onFixGuess} />
          </ul>
        )}
        {syncNote}
      </section>
    );
  }

  const fixed = run.guesses.filter((guess) => guess.fixed).length;
  const noIdea = run.checkLater.filter((item) => item.noIdea).length;
  return (
    <section
      aria-label="Deck run"
      data-testid="deck-run"
      className="flex flex-col gap-4 rounded-lg border border-gray-700 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <DeckRunName deck={run.deck} onRenamed={onDeckRenamed} />
          <p className="font-semibold" data-testid="deck-run-summary">
            {stats.cards} {stats.cards === 1 ? "card" : "cards"} in {formatDuration(stats.elapsedMs)}
            {stats.cards >= DECK_RUN_TARGET && stats.elapsedMs <= DECK_RUN_GOAL_MS ? ", under 5 minutes!" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {run.deck.id && !review && (
            <Link href={`/deck/${run.deck.id}`} className="text-sm underline">
              Open deck
            </Link>
          )}
          {/* Not while cards are still going into the deck, or they'd be left out. */}
          <Button type="button" onClick={onClose} disabled={deckSync.syncing}>
            Done
          </Button>
        </div>
      </div>
      <LiveNumbers stats={stats} finished />
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Stat
          label="Guesses"
          value={`${run.guesses.length}${fixed > 0 ? ` (${fixed} fixed)` : ""}`}
          testId="deck-run-guesses"
        />
        <Stat
          label="Check later"
          value={`${run.checkLater.length}${noIdea > 0 ? ` (${noIdea} no idea)` : ""}`}
          testId="deck-run-check-later"
        />
      </div>
      <EndNumbers stats={stats} />
      {syncNote}
      {review ? (
        <p className="text-sm text-gray-400" data-testid="deck-run-review-note">
          The cards are in the review list. Check the guesses, pick the commander, then Add all to put them in{" "}
          {run.deck.name}.
        </p>
      ) : (
        run.deck.id && (
          <CommanderPick deckId={run.deck.id} adds={run.adds} cards={cards} waiting={deckSync.syncing} />
        )
      )}
      {run.guesses.length > 0 && !review && (
        <div className="flex flex-col gap-2" data-testid="deck-run-guess-list">
          <h3 className="font-semibold">Guesses</h3>
          <p className="text-sm text-gray-400">
            These went in on a good guess. Tap the right one to swap it, or Undo to move it to check later.
          </p>
          <ul className="flex flex-col gap-3">
            {[...run.guesses].reverse().map((guess) => (
              <GuessRow key={guess.id} item={guess} canAdd={canAdd} onFix={onFixGuess} />
            ))}
          </ul>
        </div>
      )}
      {run.checkLater.length > 0 && (
        <CheckLater
          items={run.checkLater}
          canAdd={canAdd}
          collectionName={collectionName}
          onPick={onPick}
          onSkip={onSkip}
        />
      )}
    </section>
  );
}

function SignedOutStart() {
  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" disabled>
        Start deck run
      </Button>
      <p className="text-gray-400">Sign in to start a deck run.</p>
    </div>
  );
}

/** Before a run: which deck it builds, then Start. */
function StartRun({ onStart, review }: { onStart: (deck: RunDeck) => void; review: boolean }) {
  const decks = api.deck.getAll.useQuery();
  const create = api.deck.create.useMutation();
  /** "new", or an existing deck's id. */
  const [choice, setChoice] = useState("new");
  const [name, setName] = useState(() => defaultRunDeckName(new Date()));
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    if (choice !== "new") {
      const deck = decks.data?.find((entry) => entry.id === choice);
      if (deck) onStart({ key: review ? newStagedKey() : deck.id, id: deck.id, name: deck.name });
      return;
    }
    const problem = validateDeckName(name);
    if (problem) {
      setError(problem);
      return;
    }
    // With review on, Add all makes the deck.
    if (review) {
      onStart({ key: newStagedKey(), id: null, name: name.trim() });
      return;
    }
    try {
      const deck = await create.mutateAsync({ name: name.trim(), format: "commander" });
      onStart({ key: deck.id, id: deck.id, name: deck.name });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't make the deck.");
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="deck-run-start">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={selectInput}
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
          aria-label="Deck to build"
        >
          <option value="new">New deck</option>
          {(decks.data ?? []).map((deck) => (
            <option key={deck.id} value={deck.id}>
              {deck.name} ({deck.cardCount} {deck.cardCount === 1 ? "card" : "cards"})
            </option>
          ))}
        </select>
        {choice === "new" && (
          <input
            className={`${textInput} max-w-xs`}
            value={name}
            maxLength={50}
            onChange={(event) => setName(event.target.value)}
            aria-label="New deck name"
          />
        )}
        <Button type="button" onClick={() => void start()} disabled={create.isLoading}>
          Start deck run
        </Button>
      </div>
      {error && <p className="text-red-400">{error}</p>}
    </div>
  );
}

/** The run's deck name on the end screen, with Rename. */
function DeckRunName({ deck, onRenamed }: { deck: RunDeck; onRenamed: (name: string) => void }) {
  const rename = api.deck.rename.useMutation();
  return (
    <DeckName
      name={deck.name}
      onSave={async (name) => {
        // Not made yet (review on): Add all makes it with this name.
        if (!deck.id) {
          onRenamed(name.trim());
          return;
        }
        const saved = await rename.mutateAsync({ id: deck.id, name });
        onRenamed(saved.name);
      }}
    />
  );
}

/** A guess: what went in, the others it might be (tap one to swap), and Undo. */
function GuessRow({
  item,
  canAdd,
  onFix,
}: {
  item: GuessItem;
  canAdd: boolean;
  onFix: (itemId: number, option: MatchOption | null) => void;
}) {
  return (
    <li className="flex flex-col gap-2 border-t border-gray-700 pt-2 text-sm" data-testid="deck-run-guess">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {item.fixed ? "Fixed: " : item.tier === "prettySure" ? "Pretty sure: " : "Best guess: "}
          <span className="font-semibold">{item.option.name}</span>
          {item.option.detail ? ` (${item.option.detail})` : ""}
        </span>
        {!item.fixed && (
          <Button type="button" onClick={() => onFix(item.id, null)} disabled={!canAdd || item.busy}>
            Undo
          </Button>
        )}
      </div>
      {!item.fixed && item.options.length > 0 && (
        <>
          <span className="text-xs text-gray-400">Wrong? Tap the right one:</span>
          <OptionPicks
            options={item.options}
            disabled={!canAdd || item.busy}
            onPick={(option) => onFix(item.id, option)}
          />
        </>
      )}
    </li>
  );
}

/**
 * Mark one card of the run as the commander: one copy moves from the deck's
 * main board to its commander board. Legendary cards are listed first.
 */
function CommanderPick({
  deckId,
  adds,
  cards,
  waiting,
}: {
  deckId: string;
  adds: RunAdd[];
  cards: ReadonlyMap<string, RunCardInfo>;
  /** Cards are still going into the deck: wait, so the copy is there to move. */
  waiting: boolean;
}) {
  const move = api.deck.moveCard.useMutation();
  const [commander, setCommander] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const choices = useMemo(() => {
    const seen = new Map<string, RunCardInfo>();
    for (const add of adds) {
      const card = cards.get(add.cardId);
      if (card) seen.set(card.id, card);
    }
    const legendary = (card: RunCardInfo) => (card.type_line ?? "").includes("Legendary");
    return [...seen.values()].sort(
      (a, b) => Number(legendary(b)) - Number(legendary(a)) || a.name.localeCompare(b.name),
    );
  }, [adds, cards]);

  if (choices.length === 0) return null;

  const choose = async (cardId: string | null) => {
    setError(null);
    try {
      if (commander) {
        await move.mutateAsync({ deckId, cardId: commander, from: "commander", to: "main", count: 1 });
        setCommander(null);
      }
      if (cardId) {
        await move.mutateAsync({ deckId, cardId, from: "main", to: "commander", count: 1 });
        setCommander(cardId);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't move it.");
    }
  };

  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex flex-wrap items-center gap-2">
        <span>Commander</span>
        <select
          className={selectInput}
          value={commander ?? ""}
          disabled={waiting || move.isLoading}
          onChange={(event) => void choose(event.target.value || null)}
          data-testid="deck-run-commander"
        >
          <option value="">Pick your commander</option>
          {choices.map((card) => (
            <option key={card.id} value={card.id}>
              {card.name}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="text-red-400">{error}</p>}
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-gray-400">{label}</span>
      <span className="text-lg font-semibold tabular-nums" data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

/** Only what reads at a glance while scanning: time, cards, pace and value. */
function LiveNumbers({ stats, finished = false }: { stats: DeckRunStats; finished?: boolean }) {
  let pace = "...";
  if (stats.perMinute !== null) {
    pace = `${stats.perMinute.toFixed(1)} a minute`;
  }
  let projection: string | null = null;
  if (!finished && stats.projectedMs !== null) {
    projection = `${DECK_RUN_TARGET} cards in ${formatDuration(stats.projectedMs)} at this pace`;
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Stat label="Time" value={formatDuration(stats.elapsedMs)} testId="deck-run-timer" />
        <Stat label="Cards" value={`${stats.cards} of ${DECK_RUN_TARGET}`} testId="deck-run-count" />
        <Stat label="Pace" value={pace} testId="deck-run-pace" />
        <Stat
          label={stats.unpriced > 0 ? `Value (${stats.unpriced} without a price)` : "Value"}
          value={formatUsd(stats.valueCents)}
          testId="deck-run-value"
        />
      </div>
      {projection && (
        <p
          className={`text-sm ${stats.onPace ? "text-green-400" : "text-yellow-800 dark:text-yellow-300"}`}
          data-testid="deck-run-projection"
        >
          {projection}
          {stats.onPace === true ? ", on pace for 5 minutes" : stats.onPace === false ? ", behind 5 minutes" : ""}
        </p>
      )}
    </div>
  );
}

function EndNumbers({ stats }: { stats: DeckRunStats }) {
  const pips = PIP_COLOURS.filter(({ key }) => stats.pips[key] > 0);
  const tallest = Math.max(1, ...stats.curve);
  const artists = stats.artists.slice(0, 3);
  return (
    <div className="flex flex-col gap-3 text-sm" data-testid="deck-run-end">
      {stats.priciest && (
        <p data-testid="deck-run-priciest">
          Priciest: <span className="font-semibold">{stats.priciest.name}</span> at {formatUsd(stats.priciest.cents)}
        </p>
      )}
      {pips.length > 0 && (
        <p data-testid="deck-run-pips">
          Pips:{" "}
          {pips.map(({ key, label }, i) => (
            <span key={key}>
              {i > 0 ? ", " : ""}
              {stats.pips[key]} {label.toLowerCase()}
            </span>
          ))}
        </p>
      )}
      {stats.curve.some((count) => count > 0) && (
        <div className="flex flex-col gap-1">
          <span>Mana curve</span>
          <div className="flex h-20 items-end gap-1" data-testid="deck-run-curve">
            {stats.curve.map((count, i) => (
              <div key={CURVE_LABELS[i]} className="flex w-8 flex-col items-center justify-end gap-1">
                <span className="text-xs tabular-nums text-gray-400">{count}</span>
                <div className="w-full rounded-t bg-green-600" style={{ height: `${(count / tallest) * 48}px` }} />
                <span className="text-xs text-gray-400">{CURVE_LABELS[i]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {artists.length > 0 && (
        <p data-testid="deck-run-artists">
          Artists: {stats.artists.length} in all. Most cards: {artists.map((a) => `${a.name} (${a.count})`).join(", ")}
        </p>
      )}
      {stats.specialArt > 0 && (
        <p>
          {stats.specialArt} with special art (borderless, showcase, extended or full art)
        </p>
      )}
    </div>
  );
}

function CheckLater({
  items,
  canAdd,
  collectionName,
  onPick,
  onSkip,
}: {
  items: CheckLaterItem[];
  canAdd: boolean;
  collectionName: string | null;
  onPick: (itemId: number, option: MatchOption) => void;
  onSkip: (itemId: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="deck-run-pile">
      <h3 className="font-semibold">
        Check later: {items.length} {items.length === 1 ? "card" : "cards"}
      </h3>
      <p className="text-sm text-gray-400">
        Tap the right printing to add it{collectionName ? ` to ${collectionName}` : ""} and the deck, or skip it.
      </p>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 border-t border-gray-700 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {item.noIdea ? "No idea on this one. " : ""}
                {item.ocrName ? `Read as "${item.ocrName}"` : "Couldn't read the name"}
                {item.noIdea && item.options.length > 0 ? ". Long shots:" : ""}
              </span>
              <Button type="button" onClick={() => onSkip(item.id)}>
                Skip
              </Button>
            </div>
            <OptionPicks options={item.options} disabled={!canAdd} onPick={(option) => onPick(item.id, option)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Up to CHECK_LATER_OPTIONS guesses as buttons with the card's picture, to
 * tap the right printing. Also used by snap mode's queue.
 */
export function OptionPicks({
  options,
  disabled = false,
  onPick,
}: {
  options: MatchOption[];
  disabled?: boolean;
  onPick: (option: MatchOption) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.slice(0, CHECK_LATER_OPTIONS).map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={disabled}
          onClick={() => onPick(option)}
          className="flex w-28 flex-col items-center gap-1 rounded border border-gray-700 p-1 text-xs hover:border-green-500"
        >
          {option.imageUrl && (
            <Image
              src={option.imageUrl}
              alt=""
              width={100}
              height={140}
              unoptimized
              className="h-auto w-full rounded"
            />
          )}
          <span>{option.name}</span>
          {option.detail && <span className="text-gray-400">{option.detail}</span>}
        </button>
      ))}
    </div>
  );
}
