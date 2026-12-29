import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * A phone bottom sheet that works like the ones in Maps or Music: drag the
 * handle up to open it all the way, down to shrink it to a small bar at the
 * bottom. Dragging never closes it; only its X does. Tap the handle to grow
 * it a step. While it's open, the page behind doesn't scroll.
 */

export type SheetSnap = "min" | "half" | "full";

/** How tall each stop is. The small bar shows the card's name and the handle. */
export const SHEET_HEIGHT: Record<SheetSnap, string> = { min: "5.5rem", half: "60dvh", full: "92dvh" };

/** How far (px) a drag has to go before it changes the stop. */
export const SHEET_DRAG_STEP = 80;

const ORDER: SheetSnap[] = ["min", "half", "full"];

/**
 * Where the sheet lands after a drag. `pulledUp` is how far the finger moved
 * up (negative is down). A quick flick counts as a step; a long drag (three
 * steps) goes two stops. It never goes below the small bar.
 */
export function settleSheet(snap: SheetSnap, pulledUp: number, velocity = 0): SheetSnap {
  const flick = Math.abs(velocity) > 0.5;
  let steps = 0;
  if (pulledUp > SHEET_DRAG_STEP || (flick && velocity < 0 && pulledUp > 0)) steps = 1;
  if (pulledUp < -SHEET_DRAG_STEP || (flick && velocity > 0 && pulledUp < 0)) steps = -1;
  if (Math.abs(pulledUp) > SHEET_DRAG_STEP * 3) steps *= 2;
  const index = Math.min(ORDER.length - 1, Math.max(0, ORDER.indexOf(snap) + steps));
  return ORDER[index] ?? snap;
}

/** A tap on the handle: grows the sheet a stop, and from full goes back to half. */
export function tapSheet(snap: SheetSnap): SheetSnap {
  return snap === "full" ? "half" : snap === "min" ? "half" : "full";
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

/** Stops the page behind from scrolling while `active`, and puts it back after. */
export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    const { body, documentElement } = document;
    const before = { body: body.style.overflow, html: documentElement.style.overflow };
    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";
    return () => {
      body.style.overflow = before.body;
      documentElement.style.overflow = before.html;
    };
  }, [active]);
}

/** Drag state and handlers for the sheet's handle. */
export function useSheetDrag() {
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
        setSnap(tapSheet);
        return;
      }
      const elapsed = Math.max(1, event.timeStamp - began.time);
      setSnap(settleSheet(snap, moved, -moved / elapsed));
    },
    [snap],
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
