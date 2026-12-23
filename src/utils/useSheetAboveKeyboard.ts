import { useEffect, useState } from "react";
import { SHEET_QUERY } from "./useSwipeDownToClose";

/** Less than this covering the bottom of the screen is a toolbar settling, not a keyboard. */
export const KEYBOARD_MIN_PX = 80;
/** Room left above the sheet when the keyboard is up, so its top edge still shows. */
export const TOP_GAP_PX = 12;

/**
 * Keeps an add panel's bottom sheet sitting right on top of a phone's keyboard,
 * no taller than the screen that's left, so the search box and what you type
 * stay in view (Mat, issue 171: "The input jumps around and I can't see what
 * I'm typing"). Safari on iPhone doesn't shrink the page for the keyboard: it
 * slides the screen up to show the box, which hid the box and the results
 * under the keyboard and moved them on every letter. With the sheet above the
 * keyboard there's nothing for Safari to slide. Only while the panel is a
 * sheet; on a wide screen it does nothing.
 *
 * @returns a ref callback for the sheet
 */
export function useSheetAboveKeyboard() {
  const [sheet, setSheet] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const screen = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!sheet || !screen || typeof window.matchMedia !== "function" || !window.matchMedia(SHEET_QUERY).matches) return;

    const place = () => {
      // How much of the page's bottom the keyboard covers.
      const covered = Math.round(window.innerHeight - (screen.offsetTop + screen.height));
      if (covered >= KEYBOARD_MIN_PX) {
        sheet.style.bottom = `${covered}px`;
        // Its usual three quarters of the screen, or less if the keyboard leaves less.
        sheet.style.height = `${Math.max(0, Math.floor(Math.min(window.innerHeight * 0.75, screen.height - TOP_GAP_PX)))}px`;
        sheet.dataset.keyboard = "up";
      } else {
        sheet.style.bottom = "";
        sheet.style.height = "";
        delete sheet.dataset.keyboard;
      }
    };

    place();
    screen.addEventListener("resize", place);
    screen.addEventListener("scroll", place);
    return () => {
      screen.removeEventListener("resize", place);
      screen.removeEventListener("scroll", place);
      sheet.style.bottom = "";
      sheet.style.height = "";
      delete sheet.dataset.keyboard;
    };
  }, [sheet]);

  return setSheet;
}
