"use client";

import Image from "next/image";
import Link from "next/link";
import { type Collection } from "@prisma/client";
import { COLOR_SWATCH } from "~/components/collection/ui";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { api, type RouterOutputs } from "~/utils/api";
import { formatUsd, unpricedLabel } from "~/utils/price";
import { usePrefetchCollection } from "~/utils/usePrefetchCollection";

type Summaries = RouterOutputs["collection"]["summaries"];
type Summary = Summaries[string];

const COLOR_ORDER = ["W", "U", "B", "R", "G"] as const;

function ColorPips({ colors }: { colors: string[] }) {
  const shown = COLOR_ORDER.filter((color) => colors.includes(color));
  if (shown.length === 0) return null;
  return (
    <span className="inline-flex gap-1" aria-label={`Colors: ${shown.join(", ")}`}>
      {shown.map((color) => (
        <span key={color} className={`h-3 w-3 rounded-full ring-1 ring-black/10 ${COLOR_SWATCH[color]}`} />
      ))}
    </span>
  );
}

function CollectionTile({
  collection,
  summary,
  loading,
  onPrefetch,
}: {
  collection: Collection;
  summary: Summary | undefined;
  loading: boolean;
  onPrefetch: () => void;
}) {
  const name = collection.name ?? "Untitled collection";
  return (
    <li>
      <Link
        href={`/collection/${collection.id}`}
        onPointerEnter={onPrefetch}
        onFocus={onPrefetch}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-gray-800 dark:bg-gray-950 dark:hover:border-purple-700"
      >
        <span className="relative block aspect-[16/9] overflow-hidden bg-gradient-to-br from-purple-200 via-pink-100 to-amber-50 dark:from-purple-950 dark:via-gray-900 dark:to-pink-950">
          {summary?.cover ? (
            <Image
              src={summary.cover.art}
              alt=""
              fill
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="object-cover transition duration-300 group-hover:scale-105"
              unoptimized
            />
          ) : (
            <span className="flex h-full items-center justify-center text-4xl opacity-40" aria-hidden>
              ✦
            </span>
          )}
        </span>
        <span className="flex flex-1 flex-col gap-1 p-4">
          <span className="text-lg font-semibold group-hover:text-pink-600 dark:group-hover:text-pink-300">{name}</span>
          <span className={`flex flex-wrap items-center gap-x-2 text-sm ${mutedText}`}>
            {loading && !summary ? (
              <span>Counting...</span>
            ) : summary ? (
              <>
                <span>
                  {summary.count.toLocaleString("en-US")} {summary.count === 1 ? "card" : "cards"}
                </span>
                <span aria-hidden>·</span>
                <span className="font-semibold text-gray-900 dark:text-white">{formatUsd(summary.totalCents)}</span>
                {summary.foils > 0 && (
                  <>
                    <span aria-hidden>·</span>
                    <span>{summary.foils} foil</span>
                  </>
                )}
                <ColorPips colors={summary.colors} />
              </>
            ) : (
              <span>Empty. Add or import cards.</span>
            )}
          </span>
          {summary && summary.unpriced > 0 && <span className={`text-xs ${mutedText}`}>{unpricedLabel(summary.unpriced)}</span>}
          {summary?.cover && <span className="mt-auto pt-1 text-[10px] text-gray-500">Art: {summary.cover.name}, © Wizards of the Coast</span>}
        </span>
      </Link>
    </li>
  );
}

export default function CollectionsIndex() {
  const { data: collections, isLoading } = api.collection.getAll.useQuery();
  // Loads on its own so the list shows right away and the numbers follow.
  const { data: summaries, isLoading: summariesLoading } = api.collection.summaries.useQuery();
  const prefetchCollection = usePrefetchCollection(collections);

  const list = collections ?? [];
  const totals = Object.values(summaries ?? {}).reduce(
    (sum, summary) => ({ cards: sum.cards + summary.count, cents: sum.cents + summary.totalCents }),
    { cards: 0, cents: 0 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold">Your collections</h1>
          {totals.cards > 0 && (
            <p className={mutedText}>
              {totals.cards.toLocaleString("en-US")} cards worth{" "}
              <span className="font-semibold text-gray-900 dark:text-white">{formatUsd(totals.cents)}</span> across{" "}
              {list.length} {list.length === 1 ? "collection" : "collections"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/collection/create" className={primaryAction}>
            New collection
          </Link>
          <Link href="/collection/create?import=1" className={secondaryAction}>
            Import from Moxfield, Archidekt, ManaBox or Deckbox
          </Link>
        </div>
      </div>

      {isLoading ? (
        <Spinner label="Loading collections" />
      ) : list.length === 0 ? (
        <section className={`${panel} flex flex-col items-center gap-4 py-10 text-center`}>
          <h2 className="text-2xl font-bold">Start your first collection</h2>
          <p className={`max-w-md ${mutedText}`}>
            Already track your cards somewhere else? Export a file there and bring it all over in one go. Or start fresh
            and add cards by name or with your camera.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/collection/create?import=1" className={primaryAction}>
              Import from Moxfield, Archidekt, ManaBox or Deckbox
            </Link>
            <Link href="/collection/create" className={secondaryAction}>
              Start from scratch
            </Link>
          </div>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((collection) => (
            <CollectionTile
              key={collection.id}
              collection={collection}
              summary={summaries?.[collection.id]}
              loading={summariesLoading}
              onPrefetch={() => prefetchCollection(collection)}
            />
          ))}
          <li>
            <Link
              href="/collection/create"
              className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 p-6 text-center font-semibold text-gray-600 transition hover:border-pink-500 hover:text-pink-600 dark:border-gray-700 dark:text-gray-400 dark:hover:text-pink-300"
            >
              <span className="text-3xl leading-none" aria-hidden>
                +
              </span>
              New collection
            </Link>
          </li>
        </ul>
      )}

      <Link href="/collections/deleted" className={`self-start text-sm underline ${mutedText}`}>
        Deleted collections
      </Link>
    </div>
  );
}
