import { focusAt, preferContinuousFocus, refocus } from "./cameraFocus";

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
