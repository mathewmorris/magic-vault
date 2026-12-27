import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * A phone bottom sheet that works like the ones in Maps or Music: drag the
 * handle up to open it all the way, down to shrink it, and further down to
 * close it. Tap the handle to switch between half and full. The page behind
 * it doesn't scroll while it's open.
 */

export type SheetSnap = "half" | "full";

/** How tall each stop is, in dynamic viewport height. */
export const SHEET_HEIGHT: Record<SheetSnap, number> = { half: 60, full: 92 };

/** How far (px) a drag has to go before it changes the stop. */
export const SHEET_DRAG_STEP = 80;

/**
 * Where the sheet lands after a drag. `pulledUp` is how far the finger moved
 * up (negative is down). Quick flicks count as a full step.
 */
export function settleSheet(snap: SheetSnap, pulledUp: number, velocity = 0): SheetSnap | "closed" {
  const flick = Math.abs(velocity) > 0.5;
  if (pulledUp > SHEET_DRAG_STEP || (flick && velocity < 0 && pulledUp > 0)) return "full";
  if (pulledUp < -SHEET_DRAG_STEP || (flick && velocity > 0 && pulledUp < 0)) {
    // From full, one step down is half; from half, it closes.
    return snap === "full" && pulledUp > -SHEET_DRAG_STEP * 3 ? "half" : "closed";
  }
  return snap;
}

/** True on screens narrower than Tailwind's sm breakpoint, where the drawer is a bottom sheet. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && !window.matchMedia("(min-width: 640px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 640px)");
    const update = () => setPhone(!query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

/** Stops the page behind from scrolling while the sheet is open, and puts it back after. */
export function useScrollLock() {
  useEffect(() => {
    const { body, documentElement } = document;
    const before = { body: body.style.overflow, html: documentElement.style.overflow };
    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";
    return () => {
      body.style.overflow = before.body;
      documentElement.style.overflow = before.html;
    };
  }, []);
}

/** Drag state and handlers for the sheet's handle. */
export function useSheetDrag(onClose: () => void) {
  const [snap, setSnap] = useState<SheetSnap>("half");
  const [pulledUp, setPulledUp] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; time: number; moved: boolean } | null>(null);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    start.current = { y: event.clientY, time: event.timeStamp, moved: false };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!start.current) return;
    const moved = start.current.y - event.clientY;
    if (Math.abs(moved) > 4) start.current.moved = true;
    setPulledUp(moved);
  }, []);

  const finish = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const began = start.current;
      start.current = null;
      setDragging(false);
      setPulledUp(0);
      if (!began) return;
      const moved = began.y - event.clientY;
      if (!began.moved) {
        // A tap on the handle switches between half and full.
        setSnap((current) => (current === "half" ? "full" : "half"));
        return;
      }
      const elapsed = Math.max(1, event.timeStamp - began.time);
      const next = settleSheet(snap, moved, -moved / elapsed);
      if (next === "closed") onClose();
      else setSnap(next);
    },
    [onClose, snap],
  );

  const cancel = useCallback(() => {
    start.current = null;
    setDragging(false);
    setPulledUp(0);
  }, []);

  return {
    snap,
    setSnap,
    pulledUp,
    dragging,
    handlers: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: cancel },
  };
}
