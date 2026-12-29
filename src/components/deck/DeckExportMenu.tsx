"use client";

import { useEffect, useRef, useState } from "react";
import { secondaryAction } from "~/components/home/styles";
import { useToast } from "~/components/toast";
import { api } from "~/utils/api";
import { deckExportFilename, type DeckExportFormat } from "~/utils/deck/deckExport";

export type DeckExportOption = {
  format: DeckExportFormat;
  label: string;
  action: "copy" | "download";
  copied?: string;
};

export const DECK_EXPORT_OPTIONS: DeckExportOption[] = [
  { format: "text", label: "Copy as text", action: "copy", copied: "Copied the deck list." },
  { format: "arena", label: "Copy for MTG Arena", action: "copy", copied: "Copied for Arena. Import it from the Decks screen." },
  { format: "moxfield", label: "Download Moxfield CSV", action: "download" },
];

/** Runs an export and says how it went in a toast. Shared by the Export menu and the phone's More sheet. */
export function useDeckExport(deckId: string, deckName: string) {
  const utils = api.useUtils();
  const toast = useToast();
  const [pending, setPending] = useState(false);

  /** True once it's copied or downloaded. */
  async function run(option: DeckExportOption): Promise<boolean> {
    setPending(true);
    try {
      // Always ask again, so cards added a moment ago are in it.
      const text = await utils.deck.exportList.fetch({ deckId, format: option.format }, { staleTime: 0 });

      if (option.action === "copy") {
        if (!navigator.clipboard) throw new Error("no clipboard");
        await navigator.clipboard.writeText(text);
        toast.success(text === "" ? "Copied, but the deck is empty." : (option.copied ?? "Copied."));
      } else {
        const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = deckExportFilename(deckName, option.format);
        document.body.appendChild(link);
        link.click();
        link.remove();
        // Let the browser start the download before the URL goes away.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast.success("Downloaded the CSV.");
      }
      return true;
    } catch {
      toast.error(
        option.action === "copy"
          ? "Couldn't copy the deck. Your browser may have blocked it, so try the download."
          : "Couldn't export this deck. Try again.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, run };
}

/** Copies a deck as text or for Arena, or downloads it as a Moxfield-style CSV. */
export default function DeckExportMenu({ deckId, deckName }: { deckId: string; deckName: string }) {
  const { pending, run } = useDeckExport(deckId, deckName);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  // Closes on Escape or a click anywhere else.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (menu.current && e.target instanceof Node && !menu.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div className="relative" ref={menu}>
      <button
        type="button"
        className={secondaryAction}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={pending}
        onClick={() => setOpen((current) => !current)}
      >
        {pending ? "Exporting..." : "Export"}
      </button>
      {open && (
        <ul
          role="menu"
          aria-label="Export deck"
          className="absolute right-0 z-40 mt-2 flex min-w-max flex-col rounded-xl border border-gray-200 bg-white py-1 text-gray-900 shadow-lg dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
        >
          {DECK_EXPORT_OPTIONS.map((option) => (
            <li key={option.format} role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full px-4 py-2 text-left hover:bg-gray-100 focus:bg-gray-100 focus:outline-none dark:hover:bg-gray-900 dark:focus:bg-gray-900"
                disabled={pending}
                onClick={() => void run(option).then((done) => done && setOpen(false))}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
