import Image from "next/image";
import Link from "next/link";
import { mutedText } from "~/components/home/styles";
import { type CollectionCard } from "~/components/CollectionCards";

/** A strip of the last few cards added, newest first. */
export default function RecentlyAdded({ entries }: { entries: CollectionCard[] }) {
  if (entries.length === 0) return null;
  return (
    <section aria-label="Recently added" className="flex flex-col gap-2">
      <h2 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Recently added</h2>
      <ul className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {entries.map(({ card, finish }) => {
          const src = card.art ?? card.image;
          return (
          <li key={`${card.id}:${finish}`} className="w-28 shrink-0">
            <Link href={`/card/${card.id}`} className="group flex flex-col gap-1">
              <span className="relative block aspect-[4/3] overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800">
                {src && (
                  <Image
                    src={src}
                    alt=""
                    fill
                    sizes="112px"
                    className={card.art ? "object-cover" : "object-contain"}
                    unoptimized
                  />
                )}
              </span>
              <span className="truncate text-xs font-semibold group-hover:text-pink-600 dark:group-hover:text-pink-300">
                {card.name}
              </span>
            </Link>
          </li>
          );
        })}
      </ul>
    </section>
  );
}
