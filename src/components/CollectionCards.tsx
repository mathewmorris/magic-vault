"use client";

import Image from "next/image";
import Link from "next/link";
import { type RouterOutputs } from "~/utils/api";
import { conditionLabel, languageLabel } from "~/utils/import/values";
import { cardFinishes, finishLabel, formatUsd, isFinish, priceFor, type Finish } from "~/utils/price";
import BuyLinks from "./BuyLinks";
import { type View } from "./collection/CollectionToolbar";
import { iconButton, RARITY_TEXT, selectInput } from "./collection/ui";
import { mutedText } from "./home/styles";
import ManaSymbols from "./ManaSymbols";

export type CollectionCard = RouterOutputs["collection"]["cards"][number];

type Handlers = {
  disabled?: boolean;
  onIncrement: (cardId: string, finish: Finish) => void;
  onDecrement: (cardId: string, finish: Finish) => void;
  onRemove: (cardId: string, finish: Finish) => void;
  onChangeFinish: (cardId: string, from: Finish, to: Finish) => void;
};

type CollectionCardsProps = Handlers & {
  cards: CollectionCard[];
  view?: View;
  editable?: boolean;
};

type TileProps = {
  entry: CollectionCard;
  finish: Finish;
  label: string;
  editable: boolean;
  handlers: Handlers;
};

/** "LEA · 162", colored by rarity like the set symbol. */
function SetBadge({ card }: { card: CollectionCard["card"] }) {
  if (!card.set) return null;
  const rarity = card.rarity ?? "common";
  return (
    <span
      className={`truncate text-xs font-semibold uppercase tracking-wide ${RARITY_TEXT[rarity] ?? RARITY_TEXT.common}`}
      title={[card.setName, card.rarity].filter(Boolean).join(", ")}
    >
      {card.set}
      {card.collectorNumber && <span className="font-normal"> · {card.collectorNumber}</span>}
    </span>
  );
}

function FinishBadge({ finish }: { finish: Finish }) {
  if (finish === "nonfoil") return null;
  return (
    <span className="rounded-full bg-gradient-to-r from-pink-500 via-purple-400 to-amber-400 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white shadow">
      {finishLabel(finish)}
    </span>
  );
}

function CountBadge({ count }: { count: number }) {
  if (count < 2) return null;
  return (
    <span className="rounded-full bg-gray-950/80 px-2 py-0.5 text-xs font-bold text-white">x{count}</span>
  );
}

function Stepper({ entry, finish, label, handlers }: Omit<TileProps, "editable">) {
  const { card, count } = entry;
  const options = cardFinishes(card.finishes);
  const { disabled, onDecrement, onIncrement, onRemove, onChangeFinish } = handlers;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={iconButton}
          aria-label={`Remove one ${label}`}
          disabled={disabled}
          onClick={() => onDecrement(card.id, finish)}
        >
          -
        </button>
        <span className="min-w-[2ch] text-center font-semibold tabular-nums" aria-label={`${label} count`}>
          {count}
        </span>
        <button
          type="button"
          className={iconButton}
          aria-label={`Add one ${label}`}
          disabled={disabled}
          onClick={() => onIncrement(card.id, finish)}
        >
          +
        </button>
      </div>
      {options.length > 1 && (
        <label className="flex items-center">
          <span className="sr-only">Finish for {card.name}</span>
          <select
            className={`${selectInput} py-1 text-xs`}
            value={finish}
            disabled={disabled}
            onChange={(e) => {
              const to = options.find((option) => option === e.target.value);
              if (to && to !== finish) onChangeFinish(card.id, finish, to);
            }}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {finishLabel(option)}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="ml-auto text-xs font-semibold text-gray-500 underline hover:text-red-600 disabled:opacity-40 dark:text-gray-400 dark:hover:text-red-400"
        aria-label={`Remove all ${label}`}
        disabled={disabled}
        onClick={() => onRemove(card.id, finish)}
      >
        Remove
      </button>
    </div>
  );
}

function PriceLine({ entry, finish, label }: { entry: CollectionCard; finish: Finish; label: string }) {
  const price = priceFor(entry.card.prices, finish);
  return (
    <span className="shrink-0 text-sm font-semibold tabular-nums" aria-label={`${label} price`}>
      {price === null ? (
        <span className={`font-normal ${mutedText}`}>no price</span>
      ) : entry.count > 1 ? (
        <>
          {formatUsd(price)}
          <span className={`font-normal ${mutedText}`}> each</span>
        </>
      ) : (
        formatUsd(price)
      )}
    </span>
  );
}

function Extras({ entry }: { entry: CollectionCard }) {
  const { condition, language } = entry;
  if (condition === "NM" && language === "en") return null;
  return (
    <p className={`text-xs ${mutedText}`}>
      {[condition !== "NM" && conditionLabel(condition), language !== "en" && languageLabel(language)]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}

/** Art on top, a solid band with everything else under it. */
function ArtTile({ entry, finish, label, editable, handlers }: TileProps) {
  const { card, count } = entry;
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:shadow-md dark:border-gray-800 dark:bg-gray-950 dark:hover:border-purple-700">
      <Link
        href={`/card/${card.id}`}
        className="group relative block aspect-[4/3] overflow-hidden bg-gradient-to-br from-purple-100 to-pink-100 dark:from-purple-950 dark:to-gray-900"
        aria-label={card.name}
      >
        {card.art ? (
          <Image
            src={card.art}
            alt=""
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 768px) 30vw, 50vw"
            className="object-cover transition duration-300 group-hover:scale-105"
            // Straight from Scryfall's CDN: the image optimizer would count
            // against Vercel's free plan for no gain here.
            unoptimized
          />
        ) : card.image ? (
          <Image src={card.image} alt="" fill sizes="20vw" className="object-contain p-2" unoptimized />
        ) : (
          <span className="flex h-full items-center justify-center p-3 text-center font-semibold">{card.name}</span>
        )}
        <span className="absolute left-2 top-2">
          <FinishBadge finish={finish} />
        </span>
        <span className="absolute right-2 top-2">
          <CountBadge count={count} />
        </span>
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={`/card/${card.id}`}
            className="min-w-0 font-semibold leading-tight hover:text-pink-600 dark:hover:text-pink-300"
          >
            {card.name}
          </Link>
          {card.manaCost && (
            <span className="shrink-0 text-sm">
              <ManaSymbols cost={card.manaCost} size="sm" />
            </span>
          )}
        </div>
        {card.typeLine && <p className={`truncate text-xs ${mutedText}`}>{card.typeLine}</p>}
        <div className="flex items-center justify-between gap-2">
          <SetBadge card={card} />
          <PriceLine entry={entry} finish={finish} label={label} />
        </div>
        <Extras entry={entry} />
        {card.art && (
          <p className="text-[10px] leading-tight text-gray-500">
            {card.artist ? `Illus. ${card.artist} · ` : ""}© Wizards of the Coast
          </p>
        )}
        <div className="mt-auto flex flex-col gap-2 pt-1">
          {editable ? (
            <Stepper entry={entry} finish={finish} label={label} handlers={handlers} />
          ) : (
            <p className="text-sm">x{count}</p>
          )}
          <BuyLinks links={entry.buyLinks} cardName={card.name} variant="compact" />
        </div>
      </div>
    </li>
  );
}

/** The whole card picture, with the same details under it. */
function CardTile({ entry, finish, label, editable, handlers }: TileProps) {
  const { card, count } = entry;
  return (
    <li className="flex w-[146px] flex-col gap-2">
      <Link href={`/card/${card.id}`} className="relative block" aria-label={card.name}>
        {card.image ? (
          <Image
            src={card.image}
            width={146}
            height={204}
            alt=""
            className="rounded-lg shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            // Scryfall's small images are already 146 x 204.
            unoptimized
          />
        ) : (
          <span className="flex h-[204px] w-[146px] items-center justify-center rounded-lg bg-gray-200 p-2 text-center dark:bg-gray-800">
            {card.name}
          </span>
        )}
        <span className="absolute left-1.5 top-1.5">
          <FinishBadge finish={finish} />
        </span>
        <span className="absolute right-1.5 top-1.5">
          <CountBadge count={count} />
        </span>
      </Link>
      <Link
        href={`/card/${card.id}`}
        className="truncate text-sm font-semibold hover:text-pink-600 dark:hover:text-pink-300"
      >
        {card.name}
      </Link>
      <div className="flex items-center justify-between gap-1">
        <SetBadge card={card} />
        <PriceLine entry={entry} finish={finish} label={label} />
      </div>
      <Extras entry={entry} />
      {editable ? (
        <Stepper entry={entry} finish={finish} label={label} handlers={handlers} />
      ) : (
        <p className="text-sm">x{count}</p>
      )}
      <BuyLinks links={entry.buyLinks} cardName={card.name} variant="compact" />
    </li>
  );
}

/** The cards in a collection, as art tiles or as card pictures. */
export default function CollectionCards({
  cards,
  view = "art",
  editable = true,
  ...handlers
}: CollectionCardsProps) {
  if (cards.length === 0) {
    return <p className={mutedText}>No cards match.</p>;
  }

  const Tile = view === "art" ? ArtTile : CardTile;

  return (
    <ul
      className={
        view === "art"
          ? "grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4"
          : "grid grid-cols-[repeat(auto-fill,minmax(146px,1fr))] justify-items-center gap-x-4 gap-y-6"
      }
    >
      {cards.map((entry) => {
        // The API only ever stores one of the known finishes.
        const finish: Finish = isFinish(entry.finish) ? entry.finish : "nonfoil";
        return (
          <Tile
            key={`${entry.card.id}:${finish}`}
            entry={entry}
            finish={finish}
            label={`${entry.card.name} (${finishLabel(finish)})`}
            editable={editable}
            handlers={handlers}
          />
        );
      })}
    </ul>
  );
}
