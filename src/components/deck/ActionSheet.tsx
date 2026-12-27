"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { mutedText } from "~/components/home/styles";

export type SheetAction = {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** A word on the right about how it stands now, like "On". */
  status?: string;
  disabled?: boolean;
  /** Red, for actions that take something away. */
  danger?: boolean;
};

export type SheetGroup = { heading?: string; actions: SheetAction[] };

type ActionSheetProps = {
  /** What screen readers call the sheet. */
  label: string;
  /** The thing these actions are for, shown on top. */
  title: string;
  /** Groups with no actions are left out. */
  groups: SheetGroup[];
  onClose: () => void;
};

/**
 * A phone's bottom sheet of actions, one per row (docs/adr/0002). Render it
 * only while it's open. It's a native modal dialog, so focus stays inside,
 * Escape closes it and the page behind can't be tapped. It's always as tall
 * as its list, so it has no drag handle: a handle that doesn't drag is worse
 * than none.
 */
export default function ActionSheet({ label, title, groups, onClose }: ActionSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  // A layout effect, so closing runs while the dialog is still on the page
  // and the browser can hand focus back to the button that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const page = document.documentElement;
    const overflow = page.style.overflow;
    dialog.showModal();
    page.style.overflow = "hidden";
    return () => {
      page.style.overflow = overflow;
      dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className="mx-0 mb-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-black/50 focus:outline-none motion-safe:animate-toast-in dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
      onCancel={onClose}
      onClick={(event) => {
        // The content fills the dialog, so a click on the dialog itself landed on the backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-center justify-between gap-3 pb-3">
          <p className="min-w-0 truncate text-lg font-semibold">{title}</p>
          <button
            type="button"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gray-300 text-lg font-semibold leading-none transition hover:border-pink-500 hover:text-pink-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 dark:border-gray-600 dark:hover:text-pink-300"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {groups
          .filter((group) => group.actions.length > 0)
          .map((group, index) => (
            <section
              key={group.heading ?? index}
              aria-label={group.heading}
              className="border-t border-gray-200 py-2 dark:border-gray-800"
            >
              {group.heading && (
                <h2 className={`px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide ${mutedText}`}>
                  {group.heading}
                </h2>
              )}
              <ul className="flex flex-col">
                {group.actions.map((action) => (
                  <li key={action.label}>
                    <button
                      type="button"
                      className={`flex min-h-[3rem] w-full items-center gap-4 rounded-xl px-2 py-2 text-left font-semibold transition hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 disabled:opacity-50 dark:hover:bg-gray-900 ${
                        action.danger ? "text-red-600 dark:text-red-400" : ""
                      }`}
                      disabled={action.disabled}
                      onClick={() => {
                        onClose();
                        action.onSelect();
                      }}
                    >
                      {action.icon}
                      <span className="min-w-0 flex-1">{action.label}</span>
                      {action.status && <span className={`text-sm font-normal ${mutedText}`}>{action.status}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </dialog>
  );
}
