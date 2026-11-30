/**
 * Camera focus hints. Browsers only offer these on some phones (Chrome on
 * Android mostly; iOS Safari has none), so every call is a best effort that
 * quietly does nothing where it isn't supported.
 *
 * The scanner's real defence against a refocus at scan time is in
 * ~/utils/recognition/focus (it waits for the picture to settle and keeps
 * the sharpest frames). These hints make the refocus less likely: keep the
 * lens focusing continuously instead of hunting once the picture stops
 * moving, and tell it to focus where the card is.
 */

type Range = { min: number; max: number; step?: number };
type FocusCapabilities = {
  focusMode?: string[];
  focusDistance?: Range;
  pointsOfInterest?: unknown;
  zoom?: Range;
};
type FocusConstraints = MediaTrackConstraintSet & {
  focusMode?: string;
  focusDistance?: number;
  pointsOfInterest?: { x: number; y: number }[];
  zoom?: number;
};

function capabilities(track: MediaStreamTrack): FocusCapabilities {
  try {
    return (track.getCapabilities?.() ?? {}) as FocusCapabilities;
  } catch {
    return {};
  }
}

async function apply(track: MediaStreamTrack, constraints: FocusConstraints): Promise<boolean> {
  try {
    await track.applyConstraints({ advanced: [constraints] });
    return true;
  } catch {
    return false;
  }
}

/** Ask for continuous autofocus. True when the camera took it. */
export async function preferContinuousFocus(track: MediaStreamTrack): Promise<boolean> {
  if (!capabilities(track).focusMode?.includes("continuous")) return false;
  return apply(track, { focusMode: "continuous" });
}

/** Focus on a point, as fractions (0..1) of the picture. True when the camera took it. */
export async function focusAt(track: MediaStreamTrack, x: number, y: number): Promise<boolean> {
  if (!("pointsOfInterest" in capabilities(track))) return false;
  const point = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  return apply(track, { pointsOfInterest: [point] });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Make the camera focus again on a card that's held still but blurred: a
 * one-shot focus on the card where the browser offers it, else a fresh focus
 * point, else (a desktop webcam) manual focus for a moment and back to
 * continuous. True when any of these was taken. iPhones offer none of them to
 * a web page; there, moving the card a little is what makes the camera refocus.
 *
 * No zoom nudge: changing the zoom moves the whole picture (the card's
 * outline no longer fits it) and on iPhones the preview visibly jumps and
 * tears while the camera reconfigures.
 */
export async function refocus(track: MediaStreamTrack, x: number, y: number): Promise<boolean> {
  const caps = capabilities(track);
  const point = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  const hasPoint = "pointsOfInterest" in caps;
  if (caps.focusMode?.includes("single-shot")) {
    const took = await apply(track, { focusMode: "single-shot", ...(hasPoint ? { pointsOfInterest: [point] } : {}) });
    if (took) {
      // Back to continuous once it has had a moment to focus, so a card held
      // closer or further later still gets focused.
      if (caps.focusMode.includes("continuous")) {
        void sleep(1500).then(() => apply(track, { focusMode: "continuous" }));
      }
      return true;
    }
  }
  if (hasPoint && (await apply(track, { pointsOfInterest: [point] }))) return true;
  // Desktop webcams (a Logitech in Chrome, say) offer only manual and
  // continuous. Holding the lens for a moment and letting go starts a fresh
  // autofocus hunt. It's a focus setting, not a new picture size, so the
  // stream itself doesn't restart.
  if (caps.focusMode?.includes("manual") && caps.focusMode.includes("continuous")) {
    if (await apply(track, { focusMode: "manual" })) {
      await sleep(100);
      return apply(track, { focusMode: "continuous" });
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Manual focus, for calibrating a camera that stays put (a desktop webcam).

/** The lens positions a page may set by hand, or null when it can't. */
export type FocusRange = { min: number; max: number; step: number };

/** Where the lens can be set by hand: Chrome offers this on most desktop webcams, iPhones never. */
export function manualFocusRange(track: MediaStreamTrack): FocusRange | null {
  const caps = capabilities(track);
  const range = caps.focusDistance;
  if (!caps.focusMode?.includes("manual") || !range) return null;
  const { min, max } = range;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
  const step = range.step && range.step > 0 ? range.step : (max - min) / 100;
  return { min, max, step };
}

/** Whether the camera can hold its focus where it is (manual mode), even without a distance to set. */
export function canHoldFocus(track: MediaStreamTrack): boolean {
  return capabilities(track).focusMode?.includes("manual") ?? false;
}

/** The lens position the camera reports, if it reports one. */
export function currentFocusDistance(track: MediaStreamTrack): number | null {
  try {
    const value = (track.getSettings?.() as { focusDistance?: number } | undefined)?.focusDistance;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Set the lens by hand and keep it there (no autofocus). True when the camera took it. */
export async function setFocusDistance(track: MediaStreamTrack, distance: number): Promise<boolean> {
  const range = manualFocusRange(track);
  if (!range) return false;
  const clamped = Math.min(range.max, Math.max(range.min, distance));
  return apply(track, { focusMode: "manual", focusDistance: clamped });
}

/** Stop autofocus and keep the lens where it is now. True when the camera took it. */
export async function holdFocus(track: MediaStreamTrack): Promise<boolean> {
  if (!canHoldFocus(track)) return false;
  return apply(track, { focusMode: "manual" });
}

/**
 * Which camera this is, to remember its calibration. The label ("Logitech
 * Webcam C920 (046d:082d)") comes first: browsers can hand a page a new
 * deviceId on another visit, which lost the saved focus. The deviceId is the
 * fallback for a camera with no label.
 */
export function cameraId(track: MediaStreamTrack): string {
  if (track.label) return track.label;
  try {
    const id = (track.getSettings?.() as { deviceId?: string } | undefined)?.deviceId;
    if (id) return id;
  } catch {
    // Nothing else to go on.
  }
  return "camera";
}
