/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import FocusCalibration, { type FocusReading, type FocusTiming } from "./FocusCalibration";
import { FOCUS_KEY_PREFIX, loadFocus, saveFocus } from "~/utils/scan/focusCalibration";

/** The fake webcam's label, which its saved focus is kept under. */
const CAMERA = "Logitech Webcam";

const FAST: FocusTiming = { meterMs: 5, settleMs: 1, looks: 2, lookGapMs: 0 };

type Advanced = { advanced: Record<string, unknown>[] };

/** A webcam whose lens can be set by hand; the picture is sharpest at `peak`. */
function fakeWebcam({ manual = true, range = true, peak = 63 } = {}) {
  const state: { focusDistance: number; focusMode: string } = { focusDistance: 0, focusMode: "continuous" };
  const applyConstraints = jest.fn((constraints: Advanced) => {
    Object.assign(state, constraints.advanced[0]);
    return Promise.resolve();
  });
  const track = {
    label: CAMERA,
    getCapabilities: () => ({
      focusMode: manual ? ["manual", "continuous"] : ["continuous"],
      ...(range ? { focusDistance: { min: 0, max: 100, step: 1 } } : {}),
    }),
    getSettings: () => ({ deviceId: "cam-1", focusDistance: state.focusDistance }),
    applyConstraints,
  } as unknown as MediaStreamTrack;
  const measure = jest.fn(
    (): FocusReading<string> => ({
      value: 10_000 - (state.focusDistance - peak) ** 2,
      kind: "text",
      region: "card",
    }),
  );
  return { track, state, applyConstraints, measure };
}

function setup(camera = fakeWebcam()) {
  const onLockChange = jest.fn();
  const onOpenChange = jest.fn();
  const utils = render(
    <FocusCalibration
      track={camera.track}
      measure={camera.measure}
      textMin={400}
      onLockChange={onLockChange}
      onOpenChange={onOpenChange}
      timing={FAST}
    />,
  );
  return { ...utils, ...camera, onLockChange, onOpenChange };
}

beforeEach(() => window.localStorage.clear());

describe("FocusCalibration", () => {
  test("opens by itself the first time a camera that can be focused by hand shows up", async () => {
    const { onOpenChange } = setup();
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByTestId("focus-calibration").hasAttribute("open")).toBe(true);
    expect(screen.getByTestId("focus-status").textContent).toBe("autofocus");
    // The live meter reads the card's text and marks what a scan needs.
    await waitFor(() => expect(screen.getByTestId("focus-sharpness").textContent).not.toBe("..."));
    expect(screen.getByText(/a scan needs 400/)).toBeTruthy();
  });

  test("finds the sharpest lens position, holds it and saves it for this camera", async () => {
    const { applyConstraints, onLockChange, state } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Find best focus" }));
    await waitFor(() => expect(screen.getByTestId("focus-status").textContent).toBe("held, saved for this camera"), {
      timeout: 5000,
    });
    expect(state.focusMode).toBe("manual");
    expect(Math.abs(state.focusDistance - 63)).toBeLessThanOrEqual(1);
    expect(loadFocus(CAMERA)?.distance).toBe(state.focusDistance);
    expect(onLockChange).toHaveBeenLastCalledWith(true);
    // It swept the lens across the range before settling.
    const distances = applyConstraints.mock.calls.map(([c]) => c.advanced[0]?.focusDistance);
    expect(distances).toEqual(expect.arrayContaining([0, 100]));
    expect(screen.getByTestId("focus-message").textContent).toMatch(/saved for this camera/);
    // Done closes the panel, which lets scanning go on.
    fireEvent.click(screen.getByTestId("focus-done"));
  });

  test("a saved focus is set before scanning, without opening the panel", async () => {
    saveFocus(CAMERA, 42, 1800);
    const { applyConstraints, onLockChange, onOpenChange } = setup();
    await waitFor(() => expect(onLockChange).toHaveBeenLastCalledWith(true));
    expect(applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: "manual", focusDistance: 42 }] });
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
    expect(screen.getByTestId("focus-status").textContent).toBe("held, saved for this camera");
  });

  test("back to autofocus forgets the saved focus", async () => {
    saveFocus(CAMERA, 42, 1800);
    const { applyConstraints, onLockChange } = setup();
    await waitFor(() => expect(onLockChange).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByText(/^Focus:/));
    fireEvent.click(screen.getByRole("button", { name: "Back to autofocus" }));
    await waitFor(() => expect(onLockChange).toHaveBeenLastCalledWith(false));
    expect(applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ focusMode: "continuous" }] });
    expect(window.localStorage.getItem(FOCUS_KEY_PREFIX + CAMERA)).toBeNull();
    expect(onLockChange).toHaveBeenLastCalledWith(false);
  });

  test("the lens can be set by hand and saved", async () => {
    const { state, onLockChange } = setup();
    fireEvent.change(screen.getByLabelText("Lens position"), { target: { value: "30" } });
    await waitFor(() => expect(onLockChange).toHaveBeenLastCalledWith(true));
    expect(state).toEqual({ focusMode: "manual", focusDistance: 30 });
    expect(onLockChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("focus-status").textContent).toBe("held");
    fireEvent.click(screen.getByRole("button", { name: "Save this focus for this camera" }));
    expect(loadFocus(CAMERA)?.distance).toBe(30);
    expect(screen.getByTestId("focus-status").textContent).toBe("held, saved for this camera");
  });

  test("a camera that can only hold focus gets a hold button", async () => {
    const { applyConstraints, onLockChange } = setup(fakeWebcam({ range: false }));
    expect(screen.queryByLabelText("Lens position")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hold focus here" }));
    await waitFor(() => expect(onLockChange).toHaveBeenLastCalledWith(true));
    expect(applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ focusMode: "manual" }] });
    expect(onLockChange).toHaveBeenLastCalledWith(true);
  });

  test("a camera a page can't focus gets the meter only and doesn't interrupt", () => {
    const { onOpenChange } = setup(fakeWebcam({ manual: false, range: false }));
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
    expect(screen.getByTestId("focus-unsupported").textContent).toMatch(/doesn't let a web page set its focus/);
  });
});
