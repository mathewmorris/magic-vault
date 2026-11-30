/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";

import { useCardRecognizer } from "./useCardRecognizer";

jest.mock("~/utils/api", () => ({
  api: { useUtils: () => ({ scan: { match: { fetch: jest.fn() } } }) },
}));

/** How many detector calls are running right now, and the most at once. */
const mockRuns = { now: 0, most: 0, calls: 0, failNext: false };

jest.mock("./detector", () => ({
  createCardDetector: () =>
    Promise.resolve({
      kinds: ["opencv"],
      detect: async () => {
        mockRuns.calls += 1;
        if (mockRuns.failNext) {
          mockRuns.failNext = false;
          throw new Error("boom");
        }
        mockRuns.now += 1;
        mockRuns.most = Math.max(mockRuns.most, mockRuns.now);
        await new Promise((resolve) => setTimeout(resolve, 5));
        mockRuns.now -= 1;
        return null;
      },
      dispose: () => undefined,
    }),
  guideDetection: () => null,
}));

jest.mock("./embedder", () => ({
  createEmbedder: () => Promise.resolve({ modelId: "test", embed: () => Promise.resolve([1]), dispose: () => undefined }),
  embedBurst: () => Promise.resolve([1]),
}));

jest.mock("../ocr", () => ({
  createCardOcr: () => Promise.resolve({ read: () => Promise.resolve(null), terminate: () => Promise.resolve() }),
}));

// The real captureCard runs the detector once per frame; this one runs them all at once, to show they still queue.
jest.mock("./pipeline", () => ({
  captureCard: async (frames: unknown[], detector: { detect: (frame: unknown) => Promise<unknown> }) => {
    await Promise.all(frames.map((frame) => detector.detect(frame)));
    return null;
  },
}));

const frame = { data: new Uint8ClampedArray(4), width: 1, height: 1 };

beforeEach(() => {
  mockRuns.now = 0;
  mockRuns.most = 0;
  mockRuns.calls = 0;
  mockRuns.failNext = false;
});

describe("useCardRecognizer", () => {
  test("the detector runs one frame at a time, live looks and a background read alike", async () => {
    // Arrange
    const { result } = renderHook(() => useCardRecognizer());
    await act(async () => {
      await result.current.load();
    });
    await waitFor(() => expect(result.current.state.status).toBe("ready"));

    // Act: a read of a three-frame burst while two live looks come in.
    await act(async () => {
      await Promise.all([
        result.current.recognize([frame, frame, frame], { allowGuideFallback: false }),
        result.current.detect(frame),
        result.current.detect(frame),
      ]);
    });

    // Assert
    expect(mockRuns.calls).toBe(5);
    expect(mockRuns.most).toBe(1);
  });

  test("a detector call that fails doesn't hold up the next one", async () => {
    // Arrange
    const { result } = renderHook(() => useCardRecognizer());
    await act(async () => {
      await result.current.load();
    });
    mockRuns.failNext = true;

    // Act
    let failed: unknown = null;
    let next: unknown = "not run";
    await act(async () => {
      await Promise.all([
        result.current.detect(frame).catch((error: unknown) => (failed = error)),
        result.current.detect(frame).then((found) => (next = found)),
      ]);
    });

    // Assert
    expect(failed).toBeInstanceOf(Error);
    expect(next).toBeNull();
    expect(mockRuns.calls).toBe(2);
  });
});
