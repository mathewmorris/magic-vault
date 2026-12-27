import { useEffect, useRef, useState } from "react";

/** Below this the add panels are a bottom sheet (Tailwind's lg). */
export const SHEET_QUERY = "(max-width: 1023px)";
/** How far down a swipe has to go before letting go closes the sheet. */
export const CLOSE_DISTANCE = 90;

/**
 * Lets a bottom sheet be swiped down to close it (Mat, PR 172). The sheet
 * follows your finger and springs back on a short swipe. A swipe that starts
 * in a list you've scrolled down, or in a text box, scrolls or types instead.
 * Only while the panel is a sheet; on a wide screen it does nothing.
 *
 * @param sheetQuery when the panel is a sheet, if not below Tailwind's lg
 * @returns a ref callback for the sheet
 */
export function useSwipeDownToClose(onClose: () => void, sheetQuery = SHEET_QUERY) {
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  // The latest onClose, so a new function each render doesn't drop a swipe in progress.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!sheet || typeof window.matchMedia !== "function" || !window.matchMedia(sheetQuery).matches) return;

    let startY: number | null = null;
    let startX = 0;
    let dy = 0;

    const reset = () => {
      startY = null;
      dy = 0;
      sheet.style.transition = "transform 150ms ease-out";
      sheet.style.transform = "";
    };

    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch || e.touches.length > 1) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select")) return;
      // Inside the results list, only once it's scrolled to the top.
      let node: Element | null = target;
      while (node && node !== sheet) {
        if (node instanceof HTMLElement && node.scrollTop > 0) return;
        node = node.parentElement;
      }
      startY = touch.clientY;
      startX = touch.clientX;
      dy = 0;
      sheet.style.transition = "";
    };

    const onMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (startY === null || !touch) return;
      const down = touch.clientY - startY;
      // A sideways or upward swipe isn't a close.
      if (down <= 0 || Math.abs(touch.clientX - startX) > down) {
        if (dy !== 0) reset();
        return;
      }
      dy = down;
      sheet.style.transform = `translateY(${down}px)`;
    };

    const onEnd = () => {
      if (startY === null) return;
      const shouldClose = dy >= CLOSE_DISTANCE;
      reset();
      if (shouldClose) close.current();
    };

    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: true });
    sheet.addEventListener("touchend", onEnd);
    sheet.addEventListener("touchcancel", reset);
    return () => {
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", reset);
      sheet.style.transform = "";
      sheet.style.transition = "";
    };
  }, [sheet, sheetQuery]);

  return setSheet;
}
