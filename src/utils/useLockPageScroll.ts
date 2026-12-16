import { useEffect } from "react";

/** Phone-size screens, where a bottom panel covers most of the page. Bigger screens keep scrolling. */
export const PHONE_QUERY = "(max-width: 767px)";

/**
 * Holds the page still behind a panel on a phone, so a swipe in the panel doesn't scroll the
 * deck or collection under it. Safari on iPhone ignores overflow: hidden on the body, so the body
 * is pinned in place and put back where it was when the panel closes.
 */
export function useLockPageScroll(active = true) {
  useEffect(() => {
    if (!active || typeof window === "undefined" || !window.matchMedia?.(PHONE_QUERY).matches) return;
    const { body } = document;
    const scrollY = window.scrollY;
    const before = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      Object.assign(body.style, before);
      window.scrollTo(0, scrollY);
    };
  }, [active]);
}
