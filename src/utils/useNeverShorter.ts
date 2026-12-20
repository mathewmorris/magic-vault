import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/**
 * Keeps a block at the tallest height it has reached while it's on screen, so a
 * change inside it (the last missing card covered, a list emptied) doesn't pull
 * the page below up under your thumb on a phone (Mat, PR 172). It measures after
 * every render and whenever the block changes size on its own, like a picker
 * wrapping to a second line once the screen narrows.
 */
export function useNeverShorter<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [minHeight, setMinHeight] = useState(0);
  const keepTallest = useCallback(() => {
    const height = ref.current?.offsetHeight ?? 0;
    setMinHeight((current) => (height > current ? height : current));
  }, []);
  useLayoutEffect(keepTallest);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(keepTallest);
    observer.observe(el);
    return () => observer.disconnect();
  }, [keepTallest]);
  const style: CSSProperties | undefined = minHeight > 0 ? { minHeight } : undefined;
  return { ref, style };
}
