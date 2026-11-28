"use client";

import { type FormEvent, type KeyboardEvent, useState } from "react";
import { selectInput, textInput } from "~/components/collection/ui";
import { mutedText, primaryAction, secondaryAction } from "~/components/home/styles";
import { DECK_FORMATS, FORMAT_LABELS, isDeckFormat, type DeckFormat } from "~/utils/deck/checkDeck";

export const MAX_DECK_NAME_LENGTH = 50;

export function validateDeckName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "Deck name can't be empty";
  }
  if (trimmed.length > MAX_DECK_NAME_LENGTH) {
    return `Deck name can be at most ${MAX_DECK_NAME_LENGTH} characters`;
  }
  return null;
}

type DeckFormatSelectProps = {
  value: string;
  onChange: (format: DeckFormat) => void;
  disabled?: boolean;
};

export function DeckFormatSelect({ value, onChange, disabled }: DeckFormatSelectProps) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className={mutedText}>Format</span>
      <select
        className={selectInput}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          if (isDeckFormat(e.target.value)) onChange(e.target.value);
        }}
      >
        {DECK_FORMATS.map((format) => (
          <option key={format} value={format}>
            {FORMAT_LABELS[format]}
          </option>
        ))}
      </select>
    </label>
  );
}

type DeckNameProps = {
  name: string;
  onSave: (name: string) => Promise<unknown>;
  editable?: boolean;
};

/** The deck's name as a heading, with a Rename button that swaps in a form. */
export default function DeckName({ name, onSave, editable = true }: DeckNameProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function cancel() {
    setDraft(null);
    setError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (draft === null) return;

    const validationError = validateDeckName(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (draft.trim() === name) {
      cancel();
      return;
    }

    setIsSaving(true);
    try {
      await onSave(draft.trim());
      cancel();
    } catch {
      setError("Couldn't save the name. Try again.");
    } finally {
      setIsSaving(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") cancel();
  }

  if (draft === null) {
    return (
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="truncate text-2xl font-bold tracking-tight" title={name}>
          {name}
        </h1>
        {editable && (
          <button
            type="button"
            className="shrink-0 text-xs font-semibold text-gray-500 underline hover:text-pink-600 dark:text-gray-400 dark:hover:text-pink-300"
            onClick={() => setDraft(name)}
          >
            Rename
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => void save(e)}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Deck name"
          aria-invalid={error != null}
          className={`${textInput} min-w-0 flex-1`}
          type="text"
          value={draft}
          autoFocus
          disabled={isSaving}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(validateDeckName(e.target.value));
          }}
          onKeyDown={handleKeyDown}
        />
        <button type="submit" className={`${primaryAction} py-1.5`} disabled={isSaving || error != null}>
          {isSaving ? "Saving..." : "Save"}
        </button>
        <button type="button" className={`${secondaryAction} py-1.5`} onClick={cancel} disabled={isSaving}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}
