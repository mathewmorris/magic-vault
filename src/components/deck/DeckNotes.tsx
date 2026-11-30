"use client";

import { useRef, useState } from "react";
import { textInput } from "~/components/collection/ui";
import { mutedText, primaryAction, secondaryAction } from "~/components/home/styles";

/** Matches deck.setDescription's limit. */
export const MAX_DECK_NOTES_LENGTH = 1000;

type DeckNotesProps = {
  notes: string | null;
  editable?: boolean;
  onSave: (notes: string) => Promise<unknown>;
};

/**
 * The deck's notes: a small "Add notes" link while there are none, the text
 * once there is some, and a textarea while editing that saves on blur.
 */
export default function DeckNotes({ notes, editable = true, onSave }: DeckNotesProps) {
  // Only exists while editing, starting from the latest saved notes.
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // On a phone a tap blurs the textarea and clicks Save in the same moment,
  // before `saving` re-renders, so this ref stops a second save going out.
  const inFlight = useRef(false);
  const saved = notes ?? "";

  async function save() {
    if (draft === null || inFlight.current) return;
    if (draft.trim() === saved.trim()) {
      setDraft(null);
      setError(null);
      return;
    }
    if (draft.length > MAX_DECK_NOTES_LENGTH) {
      setError(`Notes can be at most ${MAX_DECK_NOTES_LENGTH} characters`);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      await onSave(draft);
      setDraft(null);
      setError(null);
    } catch {
      setError("Couldn't save your notes. Try again.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  if (draft === null) {
    if (!notes) {
      return editable ? (
        <button
          type="button"
          className="self-start text-sm font-semibold text-pink-600 underline dark:text-pink-300"
          onClick={() => setDraft("")}
        >
          Add notes
        </button>
      ) : null;
    }
    return (
      <section aria-label="Notes" className="flex flex-col gap-1">
        <div className="flex items-baseline gap-3">
          <h2 className={`text-xs font-semibold uppercase tracking-wide ${mutedText}`}>Notes</h2>
          {editable && (
            <button
              type="button"
              className="text-xs font-semibold text-gray-500 underline hover:text-pink-600 dark:text-gray-400 dark:hover:text-pink-300"
              onClick={() => setDraft(saved)}
            >
              Edit notes
            </button>
          )}
        </div>
        <p className="max-w-prose whitespace-pre-line text-sm">{notes}</p>
      </section>
    );
  }

  return (
    <section aria-label="Notes" className="flex max-w-prose flex-col gap-2">
      <textarea
        aria-label="Deck notes"
        aria-invalid={error != null}
        autoFocus
        rows={4}
        maxLength={MAX_DECK_NOTES_LENGTH}
        placeholder="Game plan, combos, cards to pick up..."
        className={textInput.replace("rounded-full", "rounded-2xl")}
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(null);
            setError(null);
          }
        }}
      />
      <div className="flex items-center gap-2">
        {/* preventDefault on mousedown keeps the textarea focused, so its blur doesn't run first. */}
        <button
          type="button"
          className={`${primaryAction} py-1.5`}
          disabled={saving}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void save()}
        >
          {saving ? "Saving..." : "Save notes"}
        </button>
        <button
          type="button"
          className={`${secondaryAction} py-1.5`}
          disabled={saving}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft(null);
            setError(null);
          }}
        >
          Cancel
        </button>
        <span className={`ml-auto text-xs ${mutedText}`}>
          {draft.length}/{MAX_DECK_NOTES_LENGTH}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
