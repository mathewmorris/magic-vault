"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Look again at most this often, however often the tab gets focus. */
export const MIN_CHECK_GAP_MS = 60_000;
/** And on this beat while the tab stays open and visible. */
export const CHECK_EVERY_MS = 15 * 60_000;
const DISMISSED_KEY = "mv_update_dismissed";

/**
 * A heads-up when a newer deploy is live (issue 133, Mat's Judge Call report:
 * "Maybe a warning next time"). The page knows the deploy it came from; it
 * asks /api/version which one is live now, when the page opens, when the tab
 * comes back into view, and every 15 minutes. A different answer shows a small
 * card at the top with Refresh and Later. Later hides it for that deploy
 * until the tab is closed. Nothing shows when the page's own id is empty (off
 * Vercel) or the check fails.
 */
export default function UpdateNotice({ buildId }: { buildId: string }) {
  const [newer, setNewer] = useState<string | null>(null);
  const lastCheck = useRef(0);

  const check = useCallback(async () => {
    if (!buildId) return;
    const now = Date.now();
    if (now - lastCheck.current < MIN_CHECK_GAP_MS) return;
    lastCheck.current = now;
    try {
      const response = await fetch("/api/version", { cache: "no-store" });
      if (!response.ok) return;
      const { id } = (await response.json()) as { id?: unknown };
      if (typeof id !== "string" || !id || id === buildId) return;
      if (readDismissed() === id) return;
      setNewer(id);
    } catch {
      // Offline or the check failed: say nothing.
    }
  }, [buildId]);

  useEffect(() => {
    if (!buildId) return;
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(onVisible, CHECK_EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.clearInterval(timer);
    };
  }, [buildId, check]);

  if (!newer) return null;

  const later = () => {
    writeDismissed(newer);
    setNewer(null);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-4">
      <section
        role="status"
        aria-live="polite"
        aria-label="Update available"
        data-update-notice
        className="pointer-events-auto flex w-full max-w-md flex-wrap items-center gap-3 rounded-lg border border-l-4 border-gray-200 border-l-purple-500 bg-white p-3 text-sm text-gray-900 shadow-lg dark:border-gray-800 dark:border-l-purple-400 dark:bg-gray-950 dark:text-white"
      >
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Fresh build on the shelf.</span> Magic Vault got an update while you were
          here. Refresh when you&apos;re ready to see it.
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={later}
            className="rounded px-3 py-1.5 font-semibold text-gray-600 hover:text-pink-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500 dark:text-gray-300 dark:hover:text-pink-400"
          >
            Later
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded bg-purple-700 px-3 py-1.5 font-semibold text-white hover:bg-purple-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 dark:hover:drop-shadow-glow"
          >
            Refresh
          </button>
        </div>
      </section>
    </div>
  );
}

function readDismissed(): string | null {
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(id: string) {
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, id);
  } catch {
    // Private mode without storage: it just hides until the next check.
  }
}
