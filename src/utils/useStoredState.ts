"use client";

import { useEffect, useState } from "react";

/**
 * useState that's also kept in this browser's localStorage, for small
 * conveniences like a picked sort. Starts from `initial` so the server and
 * first client render match, then loads the stored value. Storage that's
 * blocked or full is ignored.
 */
export function useStoredState<T>(key: string, initial: T, isValid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(initial);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored === null) return;
      const parsed: unknown = JSON.parse(stored);
      if (isValid(parsed)) setValue(parsed);
    } catch {
      // No storage, or something unreadable in it: keep the default.
    }
    // Only on first load; isValid is expected to be a stable function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function update(next: T) {
    setValue(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Not saved; it still works for this visit.
    }
  }

  return [value, update] as const;
}
