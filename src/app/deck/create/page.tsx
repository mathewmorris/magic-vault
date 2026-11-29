"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { textInput } from "~/components/collection/ui";
import { DeckFormatSelect, validateDeckName } from "~/components/deck/DeckName";
import { mutedText, panel, primaryAction, secondaryAction } from "~/components/home/styles";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { type DeckFormat } from "~/utils/deck/checkDeck";
import { mutationErrorMessage } from "~/utils/toastMessages";

export default function CreateDeckPage() {
  const router = useRouter();
  const toast = useToast();
  const utils = api.useUtils();
  const [name, setName] = useState("");
  const [format, setFormat] = useState<DeckFormat>("commander");
  const [touched, setTouched] = useState(false);
  // Came from "Import a deck list" on the decks list.
  const [forImport, setForImport] = useState(false);
  const thenImport = useRef(false);

  useEffect(() => {
    setForImport(new URLSearchParams(window.location.search).get("import") === "1");
  }, []);

  const create = api.deck.create.useMutation({
    onSuccess: (deck) => {
      void utils.deck.getAll.invalidate();
      void utils.deck.summaries.invalidate();
      toast.success(`Created "${deck.name}".`);
      router.replace(`/deck/${deck.id}${thenImport.current ? "?import=1" : ""}`);
    },
    onError: (error) => {
      toast.error(mutationErrorMessage("create your deck", error));
    },
  });

  const nameError = touched ? validateDeckName(name) : null;

  function submit(andImport: boolean) {
    setTouched(true);
    if (validateDeckName(name)) return;
    thenImport.current = andImport;
    create.mutate({ name: name.trim(), format });
  }

  const busy = create.isLoading;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold">New deck</h1>
        <p className={mutedText}>
          {forImport
            ? "Name it and pick a format, then paste your list. You check every match before anything is added."
            : "Name it and pick a format. You can add cards or paste a list once it's made."}
        </p>
      </div>
      <form
        className={`${panel} flex flex-col gap-4`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit(forImport);
        }}
      >
        <label className="flex flex-col gap-2" htmlFor="deckName">
          <span className="font-semibold">Deck name</span>
          <input
            className={textInput}
            type="text"
            id="deckName"
            placeholder="Atraxa Superfriends, Mono-Red Burn..."
            value={name}
            aria-invalid={nameError != null}
            aria-describedby={nameError ? "deckNameError" : undefined}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </label>
        {nameError && (
          <p id="deckNameError" role="alert" className="text-sm text-red-600 dark:text-red-400">
            {nameError}
          </p>
        )}
        <DeckFormatSelect value={format} onChange={setFormat} disabled={busy} />
        <div className="flex flex-wrap gap-2">
          {forImport ? (
            <>
              <button type="submit" className={`${primaryAction} disabled:opacity-50`} disabled={busy}>
                {busy && thenImport.current ? "Creating..." : "Create and import"}
              </button>
              <button type="button" className={`${secondaryAction} disabled:opacity-50`} disabled={busy} onClick={() => submit(false)}>
                Create
              </button>
            </>
          ) : (
            <>
              <button type="submit" className={`${primaryAction} disabled:opacity-50`} disabled={busy}>
                {busy && !thenImport.current ? "Creating..." : "Create"}
              </button>
              <button type="button" className={`${secondaryAction} disabled:opacity-50`} disabled={busy} onClick={() => submit(true)}>
                Create and import
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
