import {
  cameraId,
  canHoldFocus,
  currentFocusDistance,
  focusAt,
  holdFocus,
  manualFocusRange,
  preferContinuousFocus,
  refocus,
  setFocusDistance,
} from "./cameraFocus";

function fakeTrack(caps: Record<string, unknown> | null, apply = jest.fn(() => Promise.resolve())) {
  const track = {
    getCapabilities: caps === null ? undefined : () => caps,
    applyConstraints: apply,
  } as unknown as MediaStreamTrack;
  return { track, apply };
}

describe("preferContinuousFocus", () => {
  test("turns on continuous focus where the camera offers it", async () => {
    const { track, apply } = fakeTrack({ focusMode: ["manual", "single-shot", "continuous"] });
    await expect(preferContinuousFocus(track)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({ advanced: [{ focusMode: "continuous" }] });
  });

  test("does nothing where it isn't offered or can't be asked (iOS)", async () => {
    const none = fakeTrack({ focusMode: ["manual"] });
    await expect(preferContinuousFocus(none.track)).resolves.toBe(false);
    expect(none.apply).not.toHaveBeenCalled();
    await expect(preferContinuousFocus(fakeTrack(null).track)).resolves.toBe(false);
  });

  test("a refused constraint is not an error", async () => {
    const { track } = fakeTrack({ focusMode: ["continuous"] }, jest.fn(() => Promise.reject(new Error("no"))));
    await expect(preferContinuousFocus(track)).resolves.toBe(false);
  });
});

describe("focusAt", () => {
  test("focuses on the point, kept inside the picture", async () => {
    const { track, apply } = fakeTrack({ pointsOfInterest: true });
    await expect(focusAt(track, 0.5, 1.2)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({ advanced: [{ pointsOfInterest: [{ x: 0.5, y: 1 }] }] });
  });

  test("does nothing without points of interest", async () => {
    const { track, apply } = fakeTrack({});
    await expect(focusAt(track, 0.5, 0.5)).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("refocus", () => {
  test("a one-shot focus on the card, then back to continuous", async () => {
    jest.useFakeTimers();
    const { track, apply } = fakeTrack({ focusMode: ["single-shot", "continuous"], pointsOfInterest: true });
    await expect(refocus(track, 0.4, 0.6)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({
      advanced: [{ focusMode: "single-shot", pointsOfInterest: [{ x: 0.4, y: 0.6 }] }],
    });
    await jest.advanceTimersByTimeAsync(1500);
    expect(apply).toHaveBeenLastCalledWith({ advanced: [{ focusMode: "continuous" }] });
    jest.useRealTimers();
  });

  test("no one-shot focus: sets the focus point again", async () => {
    const { track, apply } = fakeTrack({ pointsOfInterest: true });
    await expect(refocus(track, 0.5, 0.5)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({ advanced: [{ pointsOfInterest: [{ x: 0.5, y: 0.5 }] }] });
  });

  test("only zoom: leaves the zoom alone (it moves the picture and tears the preview)", async () => {
    const { track, apply } = fakeTrack({ zoom: { min: 1, max: 6 } });
    await expect(refocus(track, 0.5, 0.5)).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });

  test("a desktop webcam (manual and continuous only): holds focus a moment, then back to continuous", async () => {
    const { track, apply } = fakeTrack({ focusMode: ["manual", "continuous"] });
    await expect(refocus(track, 0.5, 0.5)).resolves.toBe(true);
    expect(apply.mock.calls).toEqual([
      [{ advanced: [{ focusMode: "manual" }] }],
      [{ advanced: [{ focusMode: "continuous" }] }],
    ]);
  });

  test("nothing offered (iPhone): false, and nothing asked of the camera", async () => {
    const { track, apply } = fakeTrack({});
    await expect(refocus(track, 0.5, 0.5)).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("manual focus", () => {
  const webcam = { focusMode: ["manual", "continuous"], focusDistance: { min: 0, max: 250, step: 5 } };

  test("reads the range a desktop webcam lets a page set", () => {
    expect(manualFocusRange(fakeTrack(webcam).track)).toEqual({ min: 0, max: 250, step: 5 });
  });

  test("no range without manual mode, a distance, or a sensible range", () => {
    expect(manualFocusRange(fakeTrack({ focusMode: ["continuous"], focusDistance: { min: 0, max: 1 } }).track)).toBeNull();
    expect(manualFocusRange(fakeTrack({ focusMode: ["manual"] }).track)).toBeNull();
    expect(manualFocusRange(fakeTrack({ focusMode: ["manual"], focusDistance: { min: 1, max: 1 } }).track)).toBeNull();
    expect(manualFocusRange(fakeTrack(null).track)).toBeNull();
  });

  test("a missing step becomes a hundredth of the range", () => {
    const range = manualFocusRange(fakeTrack({ focusMode: ["manual"], focusDistance: { min: 0, max: 2 } }).track);
    expect(range?.step).toBeCloseTo(0.02);
  });

  test("sets the lens by hand, kept inside the range", async () => {
    const { track, apply } = fakeTrack(webcam);
    await expect(setFocusDistance(track, 300)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({ advanced: [{ focusMode: "manual", focusDistance: 250 }] });
  });

  test("can't set a lens it has no range for", async () => {
    const { track, apply } = fakeTrack({ focusMode: ["continuous"] });
    await expect(setFocusDistance(track, 10)).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });

  test("holds focus where manual mode exists", async () => {
    const { track, apply } = fakeTrack({ focusMode: ["manual", "continuous"] });
    expect(canHoldFocus(track)).toBe(true);
    await expect(holdFocus(track)).resolves.toBe(true);
    expect(apply).toHaveBeenCalledWith({ advanced: [{ focusMode: "manual" }] });
    await expect(holdFocus(fakeTrack({ focusMode: ["continuous"] }).track)).resolves.toBe(false);
  });

  test("reads the lens position and the camera's id from its settings", () => {
    const track = {
      getSettings: () => ({ focusDistance: 120, deviceId: "abc" }),
      label: "",
    } as unknown as MediaStreamTrack;
    expect(currentFocusDistance(track)).toBe(120);
    expect(cameraId(track)).toBe("abc");
    const bare = { getSettings: () => ({}), label: "Logitech" } as unknown as MediaStreamTrack;
    expect(currentFocusDistance(bare)).toBeNull();
    expect(cameraId(bare)).toBe("Logitech");
    // The label wins: a browser can give the same camera a new deviceId next visit.
    const both = { getSettings: () => ({ deviceId: "changes" }), label: "Logitech C920" } as unknown as MediaStreamTrack;
    expect(cameraId(both)).toBe("Logitech C920");
  });
});
