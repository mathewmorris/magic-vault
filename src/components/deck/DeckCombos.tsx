"use client";

import Link from "next/link";
import { useState } from "react";
import { chip } from "~/components/collection/ui";
import { mutedText, panel } from "~/components/home/styles";
import { CardImage } from "~/components/deck/CardBack";
import { api, type RouterOutputs } from "~/utils/api";

type Synergy = RouterOutputs["deckSynergy"]["forDeck"];
type Combo = NonNullable<Synergy["combos"]>["inDeck"][number];
type Card = Synergy["cards"][string];

type Tab = "inDeck" | "oneAway" | "picks";

/** How many picks show before "Show more". */
const PICKS_SHOWN = 15;
/** How many combos show before "Show more". */
const COMBOS_SHOWN = 8;

const SPELLBOOK_HOME = "https://commanderspellbook.com";
const comboUrl = (id: string) => `${SPELLBOOK_HOME}/combo/${encodeURIComponent(id)}/`;

const extLink = "font-semibold text-pink-600 underline-offset-2 hover:underline dark:text-pink-300";
const addButton =
  "rounded-full bg-pink-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-pink-500 disabled:opacity-50";

function cardFor(cards: Synergy["cards"], name: string): Card | undefined {
  const whole = name.trim().toLowerCase();
  return cards[whole] ?? cards[whole.split(" // ")[0]!.trim()];
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** A small card picture that links to the card page, or the name when we don't have the card. */
function CardThumb({ name, card, need }: { name: string; card: Card | undefined; need?: boolean }) {
  const ring = need ? "ring-2 ring-pink-500 ring-offset-2 ring-offset-white dark:ring-offset-gray-950" : "";
  const body =
    card?.image ? (
      <span className={`relative block aspect-[488/680] w-20 overflow-hidden rounded-[4.75%/3.5%] sm:w-24 ${ring}`}>
        <CardImage src={card.image} alt={name} fill sizes="96px" className="object-cover" unoptimized />
      </span>
    ) : (
      <span
        className={`flex aspect-[488/680] w-20 items-center justify-center rounded-lg border border-dashed border-purple-300 p-1 text-center text-[11px] leading-tight sm:w-24 dark:border-purple-700 ${ring}`}
      >
        {name}
      </span>
    );
  return (
    <span className="flex flex-col items-center gap-1">
      {card ? (
        <Link href={`/card/${card.id}`} title={name} className="block">
          {body}
        </Link>
      ) : (
        body
      )}
      {need && <span className="rounded-full bg-pink-50 px-2 text-[11px] font-semibold text-pink-700 dark:bg-pink-950/60 dark:text-pink-300">Need</span>}
    </span>
  );
}

function ComboItem({
  combo,
  cards,
  onAdd,
  adding,
}: {
  combo: Combo;
  cards: Synergy["cards"];
  onAdd?: (cardId: string, name: string) => void;
  adding: boolean;
}) {
  const missing = new Set(combo.missing.map((name) => name.toLowerCase()));
  const need = combo.missing[0];
  const needCard = need ? cardFor(cards, need) : undefined;
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-purple-100 p-3 dark:border-purple-900/70">
      <ul className="flex flex-wrap items-end gap-2" aria-label="Cards in this combo">
        {combo.cards.map((name) => (
          <li key={name}>
            <CardThumb name={name} card={cardFor(cards, name)} need={missing.has(name.toLowerCase())} />
          </li>
        ))}
      </ul>
      {combo.results.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="What it does">
          {combo.results.slice(0, 6).map((result) => (
            <li
              key={result}
              className="rounded-full bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200"
            >
              {result}
            </li>
          ))}
        </ul>
      )}
      {combo.templates.length > 0 && (
        <p className={`text-xs ${mutedText}`}>Also needs: {combo.templates.join(", ")}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
        {need && onAdd && needCard && (
          <button type="button" className={addButton} disabled={adding} onClick={() => onAdd(needCard.id, need)}>
            Add {need}
          </button>
        )}
        {combo.steps !== "" && (
          <details className="min-w-0">
            <summary className="cursor-pointer font-semibold">How it works</summary>
            <p className={`mt-1 whitespace-pre-line ${mutedText}`}>{combo.steps}</p>
          </details>
        )}
        {combo.popularity != null && combo.popularity > 0 && (
          <span className={mutedText}>In {combo.popularity.toLocaleString("en-US")} decks</span>
        )}
        <a href={comboUrl(combo.id)} target="_blank" rel="noreferrer" className={extLink}>
          Commander Spellbook
        </a>
      </div>
    </li>
  );
}

function ComboList({
  combos,
  cards,
  empty,
  onAdd,
  adding,
}: {
  combos: Combo[];
  cards: Synergy["cards"];
  empty: string;
  onAdd?: (cardId: string, name: string) => void;
  adding: boolean;
}) {
  const [all, setAll] = useState(false);
  if (combos.length === 0) return <p className={mutedText}>{empty}</p>;
  const shown = all ? combos : combos.slice(0, COMBOS_SHOWN);
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid gap-3 xl:grid-cols-2">
        {shown.map((combo) => (
          <ComboItem key={combo.id} combo={combo} cards={cards} onAdd={onAdd} adding={adding} />
        ))}
      </ul>
      {combos.length > shown.length && (
        <button type="button" className={`self-start ${chip(false)} px-3 py-1 text-sm`} onClick={() => setAll(true)}>
          Show {combos.length - shown.length} more
        </button>
      )}
    </div>
  );
}

function Picks({
  data,
  onAdd,
  adding,
}: {
  data: Synergy;
  onAdd?: (cardId: string, name: string) => void;
  adding: boolean;
}) {
  const [all, setAll] = useState(false);
  if (data.picksSkipped === "format") {
    return <p className={mutedText}>Synergy picks are for Commander decks, since that&apos;s what EDHREC tracks.</p>;
  }
  if (data.picksSkipped === "no-commander") {
    return <p className={mutedText}>Put a card on the Commander board and picks for it show up here.</p>;
  }
  if (data.picks === null) {
    return <p className={mutedText}>Couldn&apos;t reach EDHREC just now. Try again in a bit.</p>;
  }
  if (data.picks.length === 0) {
    return <p className={mutedText}>EDHREC has nothing new to suggest for this commander. Nice brew.</p>;
  }
  const shown = all ? data.picks : data.picks.slice(0, PICKS_SHOWN);
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
        {shown.map((pick) => {
          const card = cardFor(data.cards, pick.name);
          return (
            <li key={pick.name} className="flex flex-col gap-1.5">
              {card?.image ? (
                <Link href={`/card/${card.id}`} className="relative block aspect-[488/680] overflow-hidden rounded-[4.75%/3.5%]">
                  <CardImage
                    src={card.image}
                    alt={pick.name}
                    fill
                    sizes="(min-width: 1280px) 14vw, (min-width: 768px) 20vw, (min-width: 640px) 28vw, 45vw"
                    className="object-cover"
                    unoptimized
                  />
                </Link>
              ) : (
                <span className="flex aspect-[488/680] items-center justify-center rounded-lg border border-dashed border-purple-300 p-2 text-center text-sm dark:border-purple-700">
                  {pick.name}
                </span>
              )}
              <span className="truncate text-sm font-semibold" title={pick.name}>
                {pick.name}
              </span>
              <span className={`flex flex-wrap gap-x-2 text-xs ${mutedText}`}>
                {pick.synergy != null && (
                  <span title="How much more this commander's decks play it than other decks">
                    {pick.synergy >= 0 ? "+" : ""}
                    {percent(pick.synergy)} synergy
                  </span>
                )}
                {pick.inclusion != null && <span>in {percent(pick.inclusion)} of decks</span>}
              </span>
              {onAdd && card && (
                <button
                  type="button"
                  className={`${addButton} self-start`}
                  disabled={adding}
                  aria-label={`Add ${pick.name}`}
                  onClick={() => onAdd(card.id, pick.name)}
                >
                  Add
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {data.picks.length > shown.length && (
        <button type="button" className={`self-start ${chip(false)} px-3 py-1 text-sm`} onClick={() => setAll(true)}>
          Show {data.picks.length - shown.length} more
        </button>
      )}
    </div>
  );
}

/**
 * Combos and synergy picks for a deck (issue 160): the combos the deck has,
 * the ones a card away, and cards that go with its commander.
 */
export default function DeckCombos({
  deckId,
  listKey,
  onAdd,
  adding = false,
}: {
  deckId: string;
  /** Changes whenever the deck's cards do, so the panel asks again. */
  listKey: string;
  /** Adds a card to the main deck; left out when the deck can't be changed. */
  onAdd?: (cardId: string, name: string) => void;
  adding?: boolean;
}) {
  const query = api.deckSynergy.forDeck.useQuery(
    { deckId, list: listKey },
    // Keep showing the last answer while a change to the deck is looked up.
    { keepPreviousData: true, staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false, retry: 1 },
  );
  const [tab, setTab] = useState<Tab>("inDeck");
  const data = query.data;
  const combos = data?.combos;
  const commanderName = data?.commanders[0]?.split(",")[0];
  const pickLabel = data && data.commanders.length > 0 ? `Works with ${commanderName}` : "Synergy picks";

  const tabs: { id: Tab; label: string; count: number | null }[] = [
    { id: "inDeck", label: "Combos in this deck", count: combos ? combos.inDeck.length : null },
    { id: "oneAway", label: "One card away", count: combos ? combos.oneAway.length : null },
    { id: "picks", label: pickLabel, count: data?.picks && !data.picksSkipped ? data.picks.length : null },
  ];

  return (
    <section aria-label="Combos and synergy" className={`${panel} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Combos and synergy</h2>
        {query.isFetching && data && <span className={`text-xs ${mutedText}`}>Updating...</span>}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {tabs.map(({ id, label, count }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className={`${chip(tab === id)} px-3 py-1 text-sm`}
            onClick={() => setTab(id)}
          >
            {label}
            {count != null && ` (${count})`}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <p role="status" className={mutedText}>
          Looking for combos...
        </p>
      ) : query.isError || !data ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className={mutedText}>Couldn&apos;t load combos and picks.</p>
          <button type="button" className={`${chip(false)} px-3 py-1 text-sm`} onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : tab === "picks" ? (
        <Picks data={data} onAdd={onAdd} adding={adding} />
      ) : !combos ? (
        <p className={mutedText}>Couldn&apos;t reach Commander Spellbook just now. Try again in a bit.</p>
      ) : tab === "inDeck" ? (
        <ComboList
          combos={combos.inDeck}
          cards={data.cards}
          empty="No combos in this deck yet. Check One card away for the closest ones."
          adding={adding}
        />
      ) : (
        <ComboList
          combos={combos.oneAway}
          cards={data.cards}
          empty="Nothing one card away in these colors."
          onAdd={onAdd}
          adding={adding}
        />
      )}

      <p className={`text-xs ${mutedText}`}>
        Combos from{" "}
        <a href={SPELLBOOK_HOME} target="_blank" rel="noreferrer" className={extLink}>
          Commander Spellbook
        </a>
        {data?.edhrecUrl && (
          <>
            {data.picksAreTestData ? ", test picks made up for previews. The real ones are on" : ", picks from"}{" "}
            <a href={data.edhrecUrl} target="_blank" rel="noreferrer" className={extLink}>
              EDHREC
            </a>
          </>
        )}
        .
      </p>
    </section>
  );
}
