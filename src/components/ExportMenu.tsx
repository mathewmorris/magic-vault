"use client";

import { useState } from "react";
import { api } from "~/utils/api";
import { type ExportFormat } from "~/utils/import/export";
import { secondaryAction } from "./home/styles";

const OPTIONS: { format: ExportFormat; label: string; type: string }[] = [
  { format: "csv", label: "CSV (Moxfield)", type: "text/csv;charset=utf-8" },
  { format: "text", label: "Text list", type: "text/plain;charset=utf-8" },
];

/** Downloads a collection as a CSV or text file, built on the server. */
export default function ExportMenu({ collectionId }: { collectionId: string }) {
  const utils = api.useUtils();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download({ format, type }: (typeof OPTIONS)[number]) {
    setPending(true);
    setError(null);
    try {
      // Always ask again, so cards added a moment ago are in the file.
      const { text, filename } = await utils.collection.exportCsv.fetch(
        { collectionId, format },
        { staleTime: 0 },
      );
      const url = URL.createObjectURL(new Blob([text], { type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Let the browser start the download before the URL goes away.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setOpen(false);
    } catch {
      setError("Couldn't export this collection. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative">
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
          className="absolute right-0 z-40 mt-2 flex min-w-max flex-col rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-800 dark:bg-gray-950"
        >
          {OPTIONS.map((option) => (
            <li key={option.format} role="none">
              <button
                type="button"
                role="menuitem"
                className="w-full px-4 py-2 text-left hover:bg-gray-100 focus:bg-gray-100 dark:hover:bg-gray-900 dark:focus:bg-gray-900"
                disabled={pending}
                onClick={() => void download(option)}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="absolute right-0 mt-2 w-max text-sm text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
