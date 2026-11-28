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

type FocusCapabilities = { focusMode?: string[]; pointsOfInterest?: unknown };
type FocusConstraints = MediaTrackConstraintSet & {
  focusMode?: string;
  pointsOfInterest?: { x: number; y: number }[];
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
