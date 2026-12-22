import { useEffect } from "react";

/** How long after a tap a change in the page above still counts as caused by it. */
export const KEEP_IN_PLACE_MS = 4000;

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

type Anchor = { el: Element; top: number; until: number };

/**
 * Keeps the thing you just tapped where it was on screen while the page above it changes size,
 * like counts in a header growing a line. Chrome does this by itself (scroll anchoring); Safari
 * on iPhone doesn't, so a tap on "+" could slide the list and land your next tap on a card image.
 * Your own scrolling lets go of the anchor straight away.
 */
export function useKeepTappedInPlace(root: HTMLElement | null, enabled = true) {
  useEffect(() => {
    if (!enabled || !root || typeof ResizeObserver === "undefined") return;

    let anchor: Anchor | null = null;
    // The block holding what you tapped. A line above the tap can change inside a card
    // without the card or the page changing size (its neighbor in the row is taller),
    // so that block is watched too.
    let watched: Element | null = null;

    const remember = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !root.contains(target)) return;
      const el = target.closest("[data-keep-in-place], li") ?? target;
      anchor = { el, top: el.getBoundingClientRect().top, until: Date.now() + KEEP_IN_PLACE_MS };
      const block = el.parentElement && el.parentElement !== root ? el.parentElement : null;
      if (block !== watched) {
        if (watched) observer.unobserve(watched);
        if (block) observer.observe(block);
        watched = block;
      }
    };

    const settle = () => {
      if (!anchor) return;
      if (Date.now() > anchor.until || !anchor.el.isConnected) {
        anchor = null;
        return;
      }
      const shift = anchor.el.getBoundingClientRect().top - anchor.top;
      if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
    };

    const letGo = () => {
      anchor = null;
    };
    // Only keys that scroll count as scrolling yourself; Escape just closes a menu.
    const letGoOnScrollKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) anchor = null;
    };

    const observer = new ResizeObserver(settle);
    observer.observe(document.body);
    observer.observe(root);
    root.addEventListener("click", remember, true);
    window.addEventListener("wheel", letGo, { passive: true });
    window.addEventListener("touchmove", letGo, { passive: true });
    window.addEventListener("keydown", letGoOnScrollKey);

    return () => {
      observer.disconnect();
      root.removeEventListener("click", remember, true);
      window.removeEventListener("wheel", letGo);
      window.removeEventListener("touchmove", letGo);
      window.removeEventListener("keydown", letGoOnScrollKey);
    };
  }, [root, enabled]);
}
