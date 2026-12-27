"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { api, type RouterOutputs } from "~/utils/api";
import {
  LEGALITY_LABELS,
  cardImages,
  formatRarity,
  formatRulingDate,
  legalityRows,
  rulingSourceLabel,
  readCardFaces,
  smallImage,
  type Legality,
} from "~/utils/cardDetail";
import { splitOracleText, splitSymbols } from "~/utils/manaSymbols";
import { formatLongDay } from "~/utils/chart";
import {
  finishHistory,
  finishLabel,
  formatUsd,
  printingPrices,
  todayUtc,
  withToday,
  type FinishPrice,
} from "~/utils/price";
import { cardShareText } from "~/utils/share";
import BuyLinks from "./BuyLinks";
import ManaSymbols, { SymbolText } from "./ManaSymbols";
import PriceChart, { SERIES_COLORS, type ChartSeries } from "./PriceChart";
import ShareButtons from "./share/ShareButtons";
import { mutedText, secondaryAction } from "./home/styles";

export type CardDetailData = RouterOutputs["card"]["byId"];

const LEGALITY_CLASS: Record<Legality, string> = {
  legal: "bg-green-700 text-white",
  not_legal: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300",
  banned: "bg-red-700 text-white",
  restricted: "bg-blue-700 text-white",
};

interface FaceText {
  name: string;
  mana_cost?: string | null;
  type_line?: string | null;
  oracle_text?: string | null;
  power?: string | null;
  toughness?: string | null;
  loyalty?: string | null;
  flavor_text?: string | null;
}

/** Name, cost, type, rules text, stats and flavor for one face (or the whole card). */
function FaceDetails({ face, titleAs = "h2" }: { face: FaceText; titleAs?: "h1" | "h2" }) {
  const Title = titleAs;
  const stats =
    face.power != null && face.toughness != null
      ? `${face.power}/${face.toughness}`
      : face.loyalty != null
        ? `Loyalty: ${face.loyalty}`
        : null;

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:gap-3 md:p-4 dark:border-gray-700 dark:bg-gray-950/60 dark:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Title className={titleAs === "h1" ? "text-3xl font-semibold" : "text-xl font-semibold"}>
          {face.name}
        </Title>
        {face.mana_cost && <ManaSymbols cost={face.mana_cost} />}
      </div>
      {face.type_line && <p className="border-t border-gray-200 pt-4 dark:border-gray-700 md:pt-3">{face.type_line}</p>}
      {face.oracle_text && (
        <div className="flex flex-col gap-3 border-t border-gray-200 pt-4 leading-relaxed dark:border-gray-700 md:gap-2 md:pt-3 md:leading-normal">
          {splitOracleText(face.oracle_text).map((line, index) => (
            <p key={index}>
              <SymbolText segments={line} />
            </p>
          ))}
        </div>
      )}
      {face.flavor_text && (
        <p className="whitespace-pre-line italic text-gray-600 dark:text-gray-300">{face.flavor_text}</p>
      )}
      {stats && <p className="self-end font-semibold">{stats}</p>}
    </div>
  );
}

function LegalityGrid({ legalities }: { legalities: unknown }) {
  return (
    <section className="flex flex-col gap-4 md:gap-2">
      <h2 className="text-lg font-semibold">Legality</h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-2">
        {legalityRows(legalities).map(({ key, label, legality }) => (
          <li key={key} className="flex items-center gap-2">
            <span
              className={`w-24 shrink-0 rounded px-2 py-1 text-center text-xs font-semibold uppercase ${LEGALITY_CLASS[legality]}`}
            >
              {LEGALITY_LABELS[legality]}
            </span>
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type CardRuling = RouterOutputs["card"]["rulings"][number];

/** How many rulings show before "Show all". */
export const RULINGS_SHOWN = 5;

function RulingList({ rulings }: { rulings: CardRuling[] }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rulings : rulings.slice(0, RULINGS_SHOWN);

  return (
    <>
      <ul className="flex flex-col divide-y divide-gray-200 dark:divide-gray-800">
        {shown.map((ruling, index) => (
          <li key={index} className="flex flex-col gap-2 py-4 leading-relaxed first:pt-0 md:gap-1 md:py-3 md:leading-normal">
            <p>
              <SymbolText segments={splitSymbols(ruling.comment)} />
            </p>
            <p className={`text-xs ${mutedText}`}>
              {formatRulingDate(ruling.published_at)} · {rulingSourceLabel(ruling.source)}
            </p>
          </li>
        ))}
      </ul>
      {rulings.length > RULINGS_SHOWN && (
        <button
          type="button"
          className="self-start text-sm font-semibold text-pink-600 underline dark:text-pink-300"
          aria-expanded={showAll}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Show fewer rulings" : `Show all ${rulings.length} rulings`}
        </button>
      )}
    </>
  );
}

/**
 * The card's rulings. The server passes them in when the synced CardRuling
 * table has the answer (initial is then an array, maybe empty); otherwise
 * (initial null) they're fetched here, which asks Scryfall.
 */
function Rulings({ id, initial }: { id: string; initial: CardRuling[] | null }) {
  const query = api.card.rulings.useQuery(
    { id },
    { enabled: initial === null, staleTime: Infinity, retry: false },
  );
  const rulings = initial ?? query.data;

  return (
    <section className="flex flex-col gap-4 md:gap-3" aria-labelledby="rulings-heading" aria-busy={!rulings && !query.isError}>
      <h2 id="rulings-heading" className="text-lg font-semibold">
        Rulings
        {rulings && rulings.length > 0 && (
          <span className={`ml-2 text-sm font-normal ${mutedText}`}>{rulings.length}</span>
        )}
      </h2>
      {rulings ? (
        rulings.length === 0 ? (
          <p className={mutedText}>No rulings for this card.</p>
        ) : (
          <RulingList rulings={rulings} />
        )
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className={mutedText}>Couldn&apos;t load rulings right now.</p>
          <button
            type="button"
            className="text-sm font-semibold text-pink-600 underline dark:text-pink-300"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </div>
      ) : (
        <p className={mutedText}>Loading rulings...</p>
      )}
    </section>
  );
}

/** "Non-foil $1.25 · Foil $4.00", or "No price" for each finish Scryfall has none for. */
function FinishPriceList({ prices }: { prices: FinishPrice[] }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm md:justify-end md:gap-x-3 md:gap-y-0">
      {prices.map(({ finish, cents }) => (
        <span key={finish} className="whitespace-nowrap">
          <span className="text-gray-500 dark:text-gray-400">{finishLabel(finish)}</span>{" "}
          {cents === null ? <span className={mutedText}>no price</span> : formatUsd(cents)}
        </span>
      ))}
    </span>
  );
}

/** A day count note for a short history: under this many points, say when it started. */
const SHORT_HISTORY = 14;

/** This printing's market price for each finish, with its history when there is some. */
function MarketPrice({ card }: { card: CardDetailData }) {
  const prices = printingPrices(card.price?.prices, card.finishes);
  const today = todayUtc();
  const series: ChartSeries[] = prices
    .map(({ finish, cents }, index) => ({
      key: finish,
      label: finishLabel(finish),
      color: SERIES_COLORS[index % SERIES_COLORS.length]!,
      points: withToday(finishHistory(card.priceHistory, finish), cents, today),
    }))
    .filter((s) => s.points.length > 0);
  const first = card.priceHistory[0]?.day;
  const days = new Set(series.flatMap((s) => s.points.map((p) => p.day))).size;

  return (
    <section className="flex flex-col gap-4 md:gap-3" aria-labelledby="price-heading">
      <h2 id="price-heading" className="text-lg font-semibold">
        Market price
      </h2>
      <ul className="flex flex-wrap gap-3">
        {prices.map(({ finish, cents }) => (
          <li key={finish} className="flex min-w-28 flex-col rounded-lg border border-gray-300 px-3 py-2 dark:border-gray-700">
            <span className="text-sm text-gray-500 dark:text-gray-400">{finishLabel(finish)}</span>
            <span className="text-xl font-semibold">{cents === null ? "No price" : formatUsd(cents)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-500 dark:text-gray-400">TCGplayer market price, via Scryfall. Updated daily.</p>
      {first && series.length > 0 && (
        <PriceChart
          title={`${card.name} price history`}
          series={series}
          step
          note={days < SHORT_HISTORY ? `Price history started ${formatLongDay(first)}. A point gets added each day the price moves.` : undefined}
        />
      )}
    </section>
  );
}

function PrintingRow({
  printing,
  current = false,
}: {
  printing: CardDetailData["printings"][number] | CardDetailData;
  current?: boolean;
}) {
  const thumb = smallImage(printing);
  const details = [
    printing.collector_number && `#${printing.collector_number}`,
    formatRarity(printing.rarity),
    printing.released_at?.slice(0, 4),
  ]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      {thumb ? (
        <Image src={thumb} width={36} height={50} alt="" className="rounded" unoptimized />
      ) : (
        <span className="h-[50px] w-[36px] shrink-0 rounded bg-gray-200 dark:bg-gray-800" />
      )}
      {/* On a phone the prices go under the set, so a long set name isn't squeezed. */}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:items-center md:gap-3">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 md:gap-0">
          <span>
            {printing.set_name ?? printing.name}
            {printing.set && <span className="ml-1 text-gray-500 dark:text-gray-400">({printing.set.toUpperCase()})</span>}
            {current && (
              <span className="ml-2 inline-block whitespace-nowrap rounded bg-gray-200 px-1.5 py-0.5 text-xs font-semibold text-gray-800 dark:bg-gray-700 dark:text-gray-200">
                This printing
              </span>
            )}
          </span>
          {details && <span className="text-sm text-gray-500 dark:text-gray-400">{details}</span>}
        </span>
        <FinishPriceList prices={printingPrices(printing.price?.prices, printing.finishes)} />
      </span>
    </>
  );

  return (
    <li>
      {current ? (
        <div className="flex items-center gap-4 py-4 md:gap-3 md:py-2" aria-current="page">
          {body}
        </div>
      ) : (
        <Link href={`/card/${printing.id}`} className="flex items-center gap-4 py-4 hover:text-pink-600 dark:hover:text-pink-300 md:gap-3 md:py-2">
          {body}
        </Link>
      )}
    </li>
  );
}

function Printings({ card }: { card: CardDetailData }) {
  if (card.printings.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="printings-heading">
      <h2 id="printings-heading" className="text-lg font-semibold">
        Printings and prices
      </h2>
      <ul className="flex flex-col divide-y divide-gray-200 dark:divide-gray-800">
        <PrintingRow printing={card} current />
        {card.printings.map((printing) => (
          <PrintingRow key={printing.id} printing={printing} />
        ))}
      </ul>
      <p className="text-xs text-gray-500 dark:text-gray-400">TCGplayer market price per copy, via Scryfall.</p>
      {card.hasMorePrintings && card.oracle_id && (
        <a
          href={`https://scryfall.com/search?unique=prints&q=${encodeURIComponent(`oracleid:${card.oracle_id}`)}`}
          className="text-sm underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          See every printing on Scryfall
        </a>
      )}
    </section>
  );
}

export default function CardDetail({
  card,
  rulings = null,
  shareUrl,
  yourCopies,
}: {
  card: CardDetailData;
  /** Shown under the market price: the signed-in user's copies (see YourCopies). */
  yourCopies?: React.ReactNode;
  /** The card page's public address, for the share buttons. None, no buttons. */
  shareUrl?: string;
  /** From the server when the synced table has them; null to fetch them here. */
  rulings?: CardRuling[] | null;
}) {
  const images = cardImages(card);
  const faces = readCardFaces(card.card_faces);
  const [side, setSide] = useState(0);
  const image = images[side] ?? images[0];
  // Split and adventure cards share one image, so it's named after the card.
  const imageAlt = images.length > 1 ? (faces[side]?.name ?? card.name) : card.name;

  // Multi-face cards keep their rules text on each face, not at the top.
  const showFaces = faces.length > 1 && !card.oracle_text;
  const setLine = [
    card.set_name && card.set ? `${card.set_name} (${card.set.toUpperCase()})` : card.set_name,
    card.collector_number && `#${card.collector_number}`,
    formatRarity(card.rarity),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    // Below md everything stacks with room to breathe (docs/adr/0002): one side
    // margin (the layout's own), and more space between sections than inside them.
    <div className="flex flex-col gap-10 md:flex-row md:items-start md:gap-8 md:px-4">
      <div className="flex flex-col items-center gap-3 md:w-[400px] md:shrink-0">
        {image ? (
          <Image
            src={image}
            width={672}
            height={936}
            alt={imageAlt}
            priority
            sizes="(min-width: 768px) 400px, 100vw"
            className="h-auto w-full max-w-[400px] rounded-xl shadow-md"
            // Straight from Scryfall's CDN, like the collection tiles.
            unoptimized
          />
        ) : (
          <div className="flex aspect-[5/7] w-full max-w-[400px] items-center justify-center rounded-xl bg-gray-200 p-4 text-center font-semibold dark:bg-gray-800">
            {card.name}
          </div>
        )}
        {images.length > 1 && (
          <button
            type="button"
            className={secondaryAction}
            onClick={() => setSide((current) => (current + 1) % images.length)}
          >
            Flip to {faces[(side + 1) % images.length]?.name ?? "other side"}
          </button>
        )}
        {shareUrl && (
          <ShareButtons url={shareUrl} text={cardShareText(card.name)} heading="Share this card" />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-10 md:gap-6">
        {showFaces ? (
          <div className="flex flex-col gap-4">
            <h1 className="text-3xl font-semibold">{card.name}</h1>
            {faces.map((face, index) => (
              <FaceDetails key={index} face={face} />
            ))}
          </div>
        ) : (
          <FaceDetails face={card} titleAs="h1" />
        )}

        <div className={`flex flex-col gap-2 text-sm md:gap-1 ${mutedText}`}>
          {card.artist && <p>Illustrated by {card.artist}</p>}
          {setLine && <p>{setLine}</p>}
          <a
            href={card.scryfall_uri}
            className="font-semibold text-pink-600 underline dark:text-pink-300"
            target="_blank"
            rel="noopener noreferrer"
          >
            View on Scryfall
          </a>
        </div>

        <MarketPrice card={card} />
        {yourCopies}
        <BuyLinks links={card.buyLinks} cardName={card.name} />
        <LegalityGrid legalities={card.legalities} />
        <Rulings id={card.id} initial={rulings} />
        <Printings card={card} />
      </div>
    </div>
  );
}
