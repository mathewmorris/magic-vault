"use client";

import Link from "next/link";

import { DeletedTile, PlaceholderArt } from "~/components/DeletedTile";
import { mutedText, panel } from "~/components/home/styles";
import Spinner from "~/components/Spinner";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { collectionLabel, mutationErrorMessage } from "~/utils/toastMessages";

export default function DeletedCollections() {
  const toast = useToast();
  const utils = api.useUtils();
  const deleted = api.collection.getDeletedCollections.useQuery();

  const refresh = () =>
    Promise.all([
      utils.collection.getDeletedCollections.invalidate(),
      utils.collection.getAll.invalidate(),
      utils.collection.summaries.invalidate(),
      utils.collection.values.invalidate(),
    ]);

  const recover = api.collection.recover.useMutation({
    onSuccess: async (collection) => {
      await refresh();
      toast.success(`${collectionLabel(collection.name)} is back in your collections.`);
    },
    onError: (error) => toast.error(mutationErrorMessage("recover that collection", error)),
  });

  const destroy = api.collection.destroy.useMutation({
    onSuccess: async (collection) => {
      await refresh();
      toast.success(`Deleted ${collectionLabel(collection.name)} for good.`);
    },
    onError: (error) => toast.error(mutationErrorMessage("delete that collection", error)),
  });

  const collections = deleted.data ?? [];
  const busy = recover.isLoading || destroy.isLoading;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/collections" className={`self-start text-sm underline ${mutedText}`}>
          Back to your collections
        </Link>
        <h1 className="text-3xl font-bold">Deleted collections</h1>
        <p className={mutedText}>
          Bring one back, or clear it out for good. Deleted collections are cleared out on their own after 30 days.
        </p>
      </div>

      {deleted.isLoading ? (
        <Spinner label="Loading deleted collections" />
      ) : deleted.isError ? (
        <p className="text-red-600 dark:text-red-400">Couldn&apos;t load your deleted collections. Try again in a bit.</p>
      ) : collections.length === 0 ? (
        <section className={`${panel} py-10 text-center`}>
          <h2 className="text-xl font-semibold">Nothing in here</h2>
          <p className={`mt-1 ${mutedText}`}>Collections you delete wait here for 30 days in case you want them back.</p>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Deleted collections">
          {collections.map((collection) => (
            <DeletedTile
              key={collection.id}
              name={collection.name ?? "Untitled collection"}
              deletedAt={collection.deletedAt}
              art={<PlaceholderArt />}
              busy={busy}
              onRecover={() => recover.mutate({ collectionId: collection.id })}
              onDestroy={() => destroy.mutate({ collectionId: collection.id })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
