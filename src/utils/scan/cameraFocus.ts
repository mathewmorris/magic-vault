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

type FocusCapabilities = { focusMode?: string[]; pointsOfInterest?: unknown; zoom?: { min: number; max: number } };
type FocusConstraints = MediaTrackConstraintSet & {
  focusMode?: string;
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
 * point, else a tiny zoom in and back, which makes many cameras refocus.
 * True when any of these was taken. iPhones offer none of them to a web
 * page; there, moving the card a little is what makes the camera refocus.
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
  const zoom = caps.zoom;
  if (zoom && zoom.max > zoom.min) {
    const current = (track.getSettings?.() as { zoom?: number } | undefined)?.zoom ?? zoom.min;
    const nudged = Math.min(zoom.max, current + (zoom.max - zoom.min) * 0.02);
    if (nudged !== current && (await apply(track, { zoom: nudged }))) {
      await sleep(150);
      await apply(track, { zoom: current });
      return true;
    }
  }
  return false;
}
