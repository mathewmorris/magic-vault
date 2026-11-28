"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IMPORT_SITES_LABEL } from "~/components/collection/ImportHelp";
import { textInput } from "~/components/collection/ui";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import SearchBar from "~/components/SearchBar";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { collectionLabel, mutationErrorMessage } from "~/utils/toastMessages";

export default function CreateCollectionPage() {
  const router = useRouter();
  const toast = useToast();
  const [collectionName, setCollectionName] = useState("");
  const [selectedCards, setSelectedCards] = useState<string[]>([]);
  // Came from "Import from ..." on the collections list.
  const [forImport, setForImport] = useState(false);
  const thenImport = useRef(false);

  useEffect(() => {
    setForImport(new URLSearchParams(window.location.search).get("import") === "1");
  }, []);

  const { mutate: collectionMutation, isLoading } = api.collection.create.useMutation({
    onSuccess: (newCollection) => {
      toast.success(`Created ${collectionLabel(newCollection.name)}.`);
      router.replace(`/collection/${newCollection.id}${thenImport.current ? "?import=1" : ""}`);
    },
    onError: (error) => {
      toast.error(mutationErrorMessage("create your collection", error));
    },
  });

  function create(andImport: boolean) {
    thenImport.current = andImport;
    collectionMutation({ name: collectionName, cards: andImport ? [] : selectedCards });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold">New collection</h1>
        <p className={mutedText}>
          {forImport
            ? "Name it, then pick the file you exported. You check every match before anything is added."
            : "Name it, then add cards by name here, or import a file once it's made."}
        </p>
      </div>
      <form
        className={`${panel} flex flex-col gap-4`}
        onSubmit={(e) => {
          e.preventDefault();
          create(forImport);
        }}
      >
        <label className="flex flex-col gap-2" htmlFor="collectionName">
          <span className="font-semibold">Collection name</span>
          <input
            className={textInput}
            type="text"
            id="collectionName"
            placeholder="Trade binder, Elves Commander, Bulk..."
            onChange={(e) => setCollectionName(e.target.value)}
            value={collectionName}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {forImport ? (
            <>
              <button type="submit" className={`${primaryAction} disabled:opacity-50`} disabled={isLoading}>
                Create and import
              </button>
              <button type="button" className={secondaryAction} disabled={isLoading} onClick={() => create(false)}>
                Create empty
              </button>
            </>
          ) : (
            <>
              <button type="submit" className={`${primaryAction} disabled:opacity-50`} disabled={isLoading}>
                Create collection
              </button>
              <button type="button" className={secondaryAction} disabled={isLoading} onClick={() => create(true)}>
                Create, then {IMPORT_SITES_LABEL.replace("Import", "import")}
              </button>
            </>
          )}
        </div>
      </form>
      {!forImport && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Start it with some cards</h2>
          <p className={`text-sm ${mutedText}`}>Pick any cards to put in right away. You can add more later.</p>
          <SearchBar onSelectedChange={setSelectedCards} />
        </section>
      )}
    </div>
  );
}
