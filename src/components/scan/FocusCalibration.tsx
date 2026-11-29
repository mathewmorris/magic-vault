import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import Button from "~/components/Button";
import {
  cameraId,
  canHoldFocus,
  currentFocusDistance,
  holdFocus,
  manualFocusRange,
  preferContinuousFocus,
  setFocusDistance,
  type FocusRange,
} from "~/utils/scan/cameraFocus";
import {
  bestDistance,
  COARSE_STOPS,
  coarsePlan,
  FINE_STOPS,
  finePlan,
  forgetFocus,
  loadFocus,
  saveFocus,
  SharpnessMeter,
  snapToRange,
  type FocusSample,
  type SavedFocus,
} from "~/utils/scan/focusCalibration";

/**
 * A sharpness reading. `region` is what was measured (the card's outline, or
 * null for the middle of the picture); pass it back to measure the same spot
 * again while the lens moves, since a blurred card can drop its outline.
 */
export type FocusReading<R> = { value: number; kind: "text" | "picture"; region: R | null };

export type FocusTiming = {
  /** How often the meter reads the picture while the panel is open. */
  meterMs: number;
  /** How long the lens gets to move before a stop is measured. */
  settleMs: number;
  /** Looks per stop (the sharpest counts). */
  looks: number;
  lookGapMs: number;
};

export const DEFAULT_FOCUS_TIMING: FocusTiming = { meterMs: 250, settleMs: 350, looks: 3, lookGapMs: 70 };

type Props<R> = {
  track: MediaStreamTrack | null;
  /** How sharp the picture is now; with `region`, measured there. */
  measure: (region?: R | null) => FocusReading<R> | null;
  /** Text sharpness a scan needs (TEXT_SHARPNESS_MIN), marked on the meter when it reads a card's text. */
  textMin: number;
  /** Focus is held still (calibrated or set by hand), or let go. */
  onLockChange: (locked: boolean) => void;
  /** Scanning waits while the panel is open. */
  onOpenChange: (open: boolean) => void;
  timing?: FocusTiming;
};

type Phase = "idle" | "sweeping";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Focus, set once for a camera that stays put. Opens by itself the first time
 * a camera that can be focused by hand shows up, so the first step is
 * dialing focus in on a target (or any card) at the spot cards go. The lens
 * is then held there, and the setting is remembered for this camera.
 */
export default function FocusCalibration<R>({
  track,
  measure,
  textMin,
  onLockChange,
  onOpenChange,
  timing = DEFAULT_FOCUS_TIMING,
}: Props<R>) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<FocusRange | null>(null);
  const [holdable, setHoldable] = useState(false);
  const [distance, setDistance] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [saved, setSaved] = useState<SavedFocus | null>(null);
  const [dirty, setDirty] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reading, setReading] = useState<{ value: number; kind: "text" | "picture"; peak: number; fraction: number } | null>(
    null,
  );

  const meterRef = useRef(new SharpnessMeter());
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const onLockRef = useRef(onLockChange);
  onLockRef.current = onLockChange;
  const onOpenRef = useRef(onOpenChange);
  onOpenRef.current = onOpenChange;
  const sweepRef = useRef(0);

  const changeOpen = useCallback((next: boolean) => {
    setOpen(next);
    onOpenRef.current(next);
  }, []);

  const changeLocked = useCallback((next: boolean) => {
    setLocked(next);
    onLockRef.current(next);
  }, []);

  // A new camera: what it can do, and its saved focus if it has one.
  useEffect(() => {
    sweepRef.current += 1;
    setPhase("idle");
    setProgress(null);
    setMessage(null);
    setDirty(false);
    meterRef.current.reset();
    setReading(null);
    if (!track) {
      setRange(null);
      setHoldable(false);
      setSaved(null);
      changeLocked(false);
      return;
    }
    const nextRange = manualFocusRange(track);
    const camera = cameraId(track);
    const stored = nextRange ? loadFocus(camera) : null;
    setRange(nextRange);
    setHoldable(canHoldFocus(track));
    setSaved(stored);
    setDistance(stored?.distance ?? currentFocusDistance(track) ?? (nextRange ? (nextRange.min + nextRange.max) / 2 : null));
    changeLocked(false);
    let cancelled = false;
    if (stored && nextRange) {
      // After the camera's own start-up asks for continuous focus.
      void sleep(timing.settleMs).then(async () => {
        if (cancelled) return;
        if (await setFocusDistance(track, stored.distance)) {
          if (!cancelled) changeLocked(true);
        }
      });
    } else if (nextRange !== null || canHoldFocus(track)) {
      // The first time this camera shows up: calibrate before scanning.
      changeOpen(true);
    }
    return () => {
      cancelled = true;
    };
  }, [track, timing.settleMs, changeLocked, changeOpen]);

  // The live meter, while the panel is open and nothing else is measuring.
  useEffect(() => {
    if (!open || phase !== "idle") return;
    const id = setInterval(() => {
      const read = measureRef.current();
      if (!read) return;
      const meter = meterRef.current;
      const value = meter.push(read.value);
      if (value === null) return;
      setReading({ value, kind: read.kind, peak: meter.peak, fraction: meter.fraction });
    }, timing.meterMs);
    return () => clearInterval(id);
  }, [open, phase, timing.meterMs]);

  const measureStop = useCallback(
    async (region: R | null | undefined): Promise<{ value: number; region: R | null } | null> => {
      let best: { value: number; region: R | null } | null = null;
      for (let look = 0; look < timing.looks; look++) {
        if (look > 0) await sleep(timing.lookGapMs);
        const read = measureRef.current(region);
        if (read && (!best || read.value > best.value)) best = { value: read.value, region: read.region };
      }
      return best;
    },
    [timing.looks, timing.lookGapMs],
  );

  /** Sweep the lens, take the sharpest spot, hold it and remember it. */
  const findBest = useCallback(async () => {
    if (!track || !range || phase !== "idle") return;
    const run = ++sweepRef.current;
    const stale = () => sweepRef.current !== run;
    setPhase("sweeping");
    setMessage(null);
    // One spot for the whole sweep, so every stop is measured the same way.
    const region = measureRef.current()?.region ?? null;
    const samples: FocusSample[] = [];
    const coarse = coarsePlan(range);
    let total = coarse.length + FINE_STOPS;
    let done = 0;
    setProgress({ done, total });
    try {
      const visit = async (stops: number[]) => {
        for (const stop of stops) {
          if (stale()) return;
          await setFocusDistance(track, stop);
          setDistance(stop);
          await sleep(timing.settleMs);
          const read = await measureStop(region);
          if (read) samples.push({ distance: stop, sharpness: read.value });
          done += 1;
          setProgress({ done, total });
        }
      };
      await visit(coarse);
      const roughBest = bestDistance(samples);
      if (roughBest === null) throw new Error("blind");
      const gap = (range.max - range.min) / (COARSE_STOPS - 1);
      const seen = new Set(samples.map((s) => s.distance));
      const fine = finePlan(range, snapToRange(roughBest, range), gap).filter((d) => !seen.has(d));
      total = done + fine.length;
      await visit(fine);
      if (stale()) return;
      const best = bestDistance(samples);
      if (best === null) throw new Error("blind");
      const target = snapToRange(best, range);
      await setFocusDistance(track, target);
      setDistance(target);
      await sleep(timing.settleMs);
      const final = await measureStop(region);
      if (stale()) return;
      setSaved(saveFocus(cameraId(track), target, final?.value ?? null));
      setDirty(false);
      changeLocked(true);
      meterRef.current.reset();
      setMessage("Focus found and held. It's saved for this camera, so next time it's set before you scan.");
    } catch {
      if (stale()) return;
      await preferContinuousFocus(track);
      changeLocked(false);
      setMessage("Couldn't see the picture to measure it. Check the camera shows the target, then try again.");
    } finally {
      if (!stale()) {
        setPhase("idle");
        setProgress(null);
      }
    }
  }, [track, range, phase, timing.settleMs, measureStop, changeLocked]);

  const moveLens = (value: number) => {
    if (!track || !range) return;
    setDistance(value);
    setDirty(true);
    meterRef.current.reset();
    void setFocusDistance(track, value).then((took) => took && changeLocked(true));
  };

  const saveHere = () => {
    if (!track || distance === null) return;
    setSaved(saveFocus(cameraId(track), distance, reading?.value ?? null));
    setDirty(false);
    setMessage("Saved for this camera.");
  };

  const hold = async () => {
    if (!track) return;
    if (await holdFocus(track)) {
      changeLocked(true);
      setMessage("Focus held for this visit. This camera doesn't report a lens position, so it can't be remembered.");
    }
  };

  const letGo = async () => {
    sweepRef.current += 1;
    setPhase("idle");
    setProgress(null);
    if (track) {
      forgetFocus(cameraId(track));
      await preferContinuousFocus(track);
    }
    setSaved(null);
    setDirty(false);
    changeLocked(false);
    meterRef.current.reset();
    setMessage("Back to autofocus, and the saved focus is forgotten.");
  };

  const sweeping = phase === "sweeping";
  const status = sweeping
    ? "finding focus"
    : locked
      ? saved && !dirty
        ? "held, saved for this camera"
        : "held"
      : "autofocus";
  const threshold = reading?.kind === "text" && reading.peak > 0 ? Math.min(1, textMin / reading.peak) : null;

  return (
    <details
      open={open}
      onToggle={(event) => {
        const next = (event.currentTarget as HTMLDetailsElement).open;
        if (next !== open) changeOpen(next);
      }}
      className="w-full max-w-xl rounded-lg border border-gray-300 p-3 text-sm text-gray-700 dark:border-gray-700 dark:text-gray-300"
      data-testid="focus-calibration"
    >
      <summary className="cursor-pointer font-semibold">
        Focus: <span data-testid="focus-status">{status}</span>
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <p className="text-gray-600 dark:text-gray-400">
          For a camera that stays put. Lay a{" "}
          <Link href="/focus-target" target="_blank" className="underline">
            focus target
          </Link>{" "}
          (or any card) where your cards go, then find the best focus. It&apos;s held there so the camera stops
          hunting, and remembered for this camera. Scanning waits while this is open.
        </p>

        <div className="flex flex-col gap-1" data-testid="focus-meter">
          <div className="flex items-baseline justify-between gap-2">
            <span>
              Sharpness{reading ? (reading.kind === "text" ? " of the card's text" : " of the middle") : ""}
            </span>
            <code data-testid="focus-sharpness">{reading ? Math.round(reading.value) : "..."}</code>
          </div>
          <div className="relative h-3 w-full overflow-hidden rounded bg-gray-200 dark:bg-gray-800">
            <div
              className={`h-full ${reading && reading.fraction > 0.95 ? "bg-green-500" : "bg-purple-500"}`}
              style={{ width: `${Math.round((reading?.fraction ?? 0) * 100)}%` }}
            />
            {threshold !== null && (
              <div
                className="absolute top-0 h-full w-0.5 bg-pink-500"
                style={{ left: `${Math.round(threshold * 100)}%` }}
                title={`A scan needs ${textMin}`}
              />
            )}
          </div>
          <span className="text-xs text-gray-600 dark:text-gray-400">
            {reading
              ? `Best so far ${Math.round(reading.peak)}${reading.kind === "text" ? `; a scan needs ${textMin}, a sharp webcam picture is about 300+` : ""}. Higher is sharper.`
              : "Reading the picture..."}
          </span>
        </div>

        {range ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={() => void findBest()} disabled={sweeping || !track}>
                {sweeping ? "Finding focus..." : "Find best focus"}
              </Button>
              {locked && !sweeping && (
                <Button type="button" onClick={() => void letGo()}>
                  Back to autofocus
                </Button>
              )}
              {open && !sweeping && (
                <Button type="button" onClick={() => changeOpen(false)} data-testid="focus-done">
                  {locked ? "Done, start scanning" : "Skip for now"}
                </Button>
              )}
            </div>
            {progress && (
              <progress className="w-full" max={progress.total} value={progress.done} aria-label="Finding focus" />
            )}
            <label className="flex flex-col gap-1">
              <span>
                Lens, by hand{distance !== null ? `: ${Math.round(distance * 100) / 100}` : ""}
              </span>
              <input
                type="range"
                min={range.min}
                max={range.max}
                step={range.step}
                value={distance ?? range.min}
                disabled={sweeping}
                onChange={(event) => moveLens(Number(event.target.value))}
                aria-label="Lens position"
              />
            </label>
            {dirty && !sweeping && (
              <div>
                <Button type="button" onClick={saveHere}>
                  Save this focus for this camera
                </Button>
              </div>
            )}
          </>
        ) : holdable ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-gray-600 dark:text-gray-400">
              Let it focus on the target, then hold it there.
            </span>
            <Button type="button" onClick={() => void hold()} disabled={!track}>
              Hold focus here
            </Button>
            {locked && (
              <Button type="button" onClick={() => void letGo()}>
                Back to autofocus
              </Button>
            )}
            {open && (
              <Button type="button" onClick={() => changeOpen(false)} data-testid="focus-done">
                {locked ? "Done, start scanning" : "Skip for now"}
              </Button>
            )}
          </div>
        ) : (
          <p className="text-gray-600 dark:text-gray-400" data-testid="focus-unsupported">
            {track
              ? "This camera doesn't let a web page set its focus (iPhones never do). Use the meter instead: move the card closer or further until it peaks."
              : "Waiting for the camera."}
          </p>
        )}

        {message && (
          <p className="text-gray-600 dark:text-gray-400" data-testid="focus-message">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
