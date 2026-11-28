import Link from "next/link";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import { IMPORT_SITES_LABEL } from "./ImportHelp";

type EmptyCollectionProps = {
  collectionId: string;
  onImport: () => void;
  onAdd: () => void;
};

/** What a new collection shows: the three ways to fill it. */
export default function EmptyCollection({ collectionId, onImport, onAdd }: EmptyCollectionProps) {
  return (
    <section aria-label="Fill this collection" className={`${panel} flex flex-col items-center gap-5 py-10 text-center`}>
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-bold">No cards yet</h2>
        <p className={`max-w-md ${mutedText}`}>
          Bring your cards over from another site in one go, look them up one at a time, or point your camera at them.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className={primaryAction} onClick={onImport}>
          {IMPORT_SITES_LABEL}
        </button>
        <button type="button" className={secondaryAction} onClick={onAdd}>
          Add cards
        </button>
        <Link href={`/scan?collection=${encodeURIComponent(collectionId)}`} className={secondaryAction}>
          Scan cards
        </Link>
      </div>
    </section>
  );
}
