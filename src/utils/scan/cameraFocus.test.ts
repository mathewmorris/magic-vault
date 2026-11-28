import { focusAt, preferContinuousFocus } from "./cameraFocus";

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
