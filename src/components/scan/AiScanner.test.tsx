/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";

import type { ScanCard } from "~/server/api/routers/scan";
import type { Detection } from "~/utils/recognition/browser/detector";
import type { CardCapture } from "~/utils/recognition/browser/pipeline";
import { EMBED_MODEL } from "~/utils/recognition/model";
import { MAX_SCAN_ATTEMPTS } from "~/utils/recognition/scanLoop";
import { LOCK_VIBRATION_MS } from "~/utils/scan/lockSignal";
import type { CardOcrResult } from "~/utils/recognition/ocr";
import type { ScanCollection } from "~/utils/scan/useScanCollection";
import AiScanner, { MAX_SOFT_LOOKS, type ScannerTiming, userViewRequested } from "./AiScanner";
import { KNOBS_KEY } from "./ScoringTuner";
import { readScanLog } from "~/utils/recognition/scanLog";
import { MAX_WAITING_SNAPS } from "~/utils/scan/snapQueue";
import { DEFAULT_KNOBS, knobs, setKnobs } from "~/utils/recognition/scoringConfig";

// ---- Mocks for everything heavy: camera, models, OCR, server. ----

type StatusResult = {
  data?: { enabled: boolean; modelId: string; indexed: number };
  isLoading: boolean;
  isError: boolean;
};

const mockState = {
  status: { isLoading: false, isError: false } as StatusResult,
  detection: null as Detection | null,
  detectorLoad: null as (() => Promise<unknown>) | null,
  detectCalls: 0,
  /** Holds live detection from the first text sharpness look until it resolves. */
  holdAfterLook: null as Promise<void> | null,
};
const mockFetch = jest.fn();
/** What scan.runCards returns for a deck run's stats. */
const mockRunCards: unknown[] = [];
const mockCaptureCard = jest.fn();
const mockOcrRead = jest.fn();
/** The deck a deck run builds: what the deck router was asked to do. */
const mockDeckCreate = jest.fn((input: { name: string }) => Promise.resolve({ id: "deck-1", name: input.name }));
const mockDeckAdd = jest.fn((_input: unknown) => Promise.resolve({}));
const mockDeckRemove = jest.fn((_input: unknown) => Promise.resolve({ removed: true }));
const mockDeckMove = jest.fn((_input: unknown) => Promise.resolve({}));
const mockDecks: { id: string; name: string; cardCount: number }[] = [];

const mockReportMiss = jest.fn();
jest.mock("~/utils/api", () => ({
  api: {
    useUtils: () => ({ scan: { match: { fetch: mockFetch } } }),
    scan: {
      status: { useQuery: () => mockState.status },
      runCards: { useQuery: () => ({ data: mockRunCards }) },
      reportMiss: { useMutation: () => ({ mutate: mockReportMiss }) },
    },
    deck: {
      getAll: { useQuery: () => ({ data: mockDecks }) },
      create: { useMutation: () => ({ mutateAsync: mockDeckCreate, isLoading: false }) },
      rename: { useMutation: () => ({ mutateAsync: jest.fn() }) },
      addCard: { useMutation: () => ({ mutateAsync: mockDeckAdd }) },
      removeCard: { useMutation: () => ({ mutateAsync: mockDeckRemove }) },
      moveCard: { useMutation: () => ({ mutateAsync: mockDeckMove, isLoading: false }) },
    },
  },
}));

const mockCanvas = { width: 640, height: 480 } as HTMLCanvasElement;
const mockGrab = jest.fn((_maxSide?: number) => mockCanvas);

jest.mock("~/components/CameraFeed", () => ({
  __esModule: true,
  default: function FakeCameraFeed(props: {
    onReady?: (size: { width: number; height: number }) => void;
    onFrameSource?: (grab: ((maxSide?: number) => HTMLCanvasElement | null) | null) => void;
    overlay?: React.ReactNode;
    showCaptureButton?: boolean;
  }) {
    const { onReady, onFrameSource } = props;
    useEffect(() => {
      onReady?.({ width: 640, height: 480 });
      onFrameSource?.(mockGrab);
      return () => onFrameSource?.(null);
    }, [onReady, onFrameSource]);
    return (
      <div>
        {props.overlay}
        {props.showCaptureButton !== false && <button type="button">Capture</button>}
      </div>
    );
  },
}));

const mockCanvasToRgba = jest.fn((_canvas: unknown, _maxSide?: number) => ({
  data: new Uint8ClampedArray(4),
  width: 640,
  height: 480,
}));
const mockDataUrl = jest.fn(() => "data:image/png;base64,AAAA");

jest.mock("~/utils/recognition/browser/frame", () => ({
  canvasToRgba: (canvas: unknown, maxSide?: number) => mockCanvasToRgba(canvas, maxSide),
  rgbaToCanvas: () => ({}),
  rgbaToDataUrl: () => mockDataUrl(),
  releaseCanvas: () => undefined,
}));

jest.mock("~/utils/recognition/browser/detector", () => ({
  createCardDetector: () =>
    mockState.detectorLoad
      ? mockState.detectorLoad()
      : Promise.resolve({
          kinds: ["opencv"],
          detect: async () => {
            mockState.detectCalls += 1;
            if (mockState.holdAfterLook && mockLook.textLooks > 0) await mockState.holdAfterLook;
            return mockState.detection;
          },
          dispose: () => undefined,
        }),
  guideDetection: () => null,
}));

jest.mock("~/utils/recognition/browser/embedder", () => ({
  createEmbedder: () =>
    Promise.resolve({ modelId: "test", embed: () => Promise.resolve([1, 0]), dispose: () => undefined }),
  embedBurst: () => Promise.resolve([0.6, 0.8]),
}));

jest.mock("~/utils/recognition/browser/pipeline", () => ({
  captureCard: (...args: unknown[]) => mockCaptureCard(...args) as Promise<unknown>,
}));

jest.mock("~/utils/recognition/ocr", () => ({
  createCardOcr: () =>
    Promise.resolve({
      read: (...args: unknown[]) => mockOcrRead(...args) as Promise<unknown>,
      terminate: () => Promise.resolve(),
    }),
}));

// Text sharpness and the card signature, set per test. The real ones need real pixels.
/** What the mocked cues see: text sharpness, which card, and odd looks to come (a wobble that reads as "second" once each). */
const mockLook = { sharpness: 1500, card: "first" as "first" | "second", oddLooks: 0, textLooks: 0 };
jest.mock("~/utils/recognition/geometry", () => ({
  ...jest.requireActual<object>("~/utils/recognition/geometry"),
  warpQuad: () => ({ data: new Uint8ClampedArray(4), width: 488, height: 680 }),
}));
jest.mock("~/utils/recognition/focus", () => ({
  ...jest.requireActual<object>("~/utils/recognition/focus"),
  textSharpness: () => mockLook.sharpness,
  cardTextSharpness: () => {
    mockLook.textLooks += 1;
    return mockLook.sharpness;
  },
}));
jest.mock("~/utils/recognition/cardSignature", () => ({
  ...jest.requireActual<object>("~/utils/recognition/cardSignature"),
  cardSignature: () => {
    const odd = mockLook.oddLooks > 0;
    if (odd) mockLook.oddLooks -= 1;
    return mockLook.card === "first" && !odd ? new Float32Array([1, -1, 1, -1]) : new Float32Array([-1, 1, -1, 1]);
  },
}));

// ---- Test data ----

function card(id: string, name: string, set: string, number: string): ScanCard {
  return {
    id,
    name,
    set,
    set_name: set.toUpperCase(),
    collector_number: number,
    lang: "en",
    rarity: "common",
    layout: "normal",
    image_uris: null,
    card_faces: null,
  };
}

const bolt = card("bolt-m11", "Lightning Bolt", "m11", "149");
const bolt2xm = card("bolt-2xm", "Lightning Bolt", "2xm", "141");
const shock = card("shock-m21", "Shock", "m21", "159");

const quad: Detection["quad"] = [
  { x: 100, y: 50 },
  { x: 300, y: 50 },
  { x: 300, y: 330 },
  { x: 100, y: 330 },
];

const flatCard = { data: new Uint8ClampedArray(4), width: 488, height: 680 };
const capture: CardCapture = {
  detection: { quad, score: 0.9, source: "opencv" },
  cards: [flatCard, flatCard],
  best: flatCard,
  loose: flatCard,
  frame: flatCard,
};

const boltOcr: CardOcrResult = {
  name: "Lightning Bolt",
  collector: {
    collectorNumber: "149",
    setCode: "m11",
    lang: "en",
    rarity: "C",
    total: "249",
    foilMark: "nonfoil",
  },
  rawTitle: "Lightning Bolt R",
  rawCollector: "149/249 C\nM11 • EN",
};

const FAST: Partial<ScannerTiming> = {
  tickMs: 10,
  stableMs: 40,
  burstGapMs: 1,
  burstSize: 3,
  missesToLeave: 3,
  noCardMs: 100,
  flashMs: 50,
  snapLiveGapMs: 10,
  snapRestMs: 1,
};

const readyStatus: StatusResult = {
  data: { enabled: true, modelId: EMBED_MODEL.id, indexed: 30000 },
  isLoading: false,
  isError: false,
};

const mockAdd = jest.fn();
const mockUndo = jest.fn();
const mockRemove = jest.fn();
const mockSetRunDeck = jest.fn();

type HarnessProps = {
  onUnavailable?: (notice: string, reason?: string) => void;
  debug?: boolean;
  auth?: "signed-in" | "signed-out" | "loading";
  collectionName?: string | null;
  timing?: Partial<ScannerTiming>;
  /** Scans wait in the review list (the scanReview flag). */
  review?: boolean;
  /** Deck run v2 (the deckRunV2 flag); on unless a test says. */
  deckRunV2?: boolean;
};

/** A stand-in for useScanCollection: adds and undoes instantly. */
function Harness({
  onUnavailable = jest.fn(),
  debug,
  auth = "signed-in",
  collectionName = "Burn",
  timing = FAST,
  review = false,
  deckRunV2 = true,
}: HarnessProps) {
  const [addedName, setAddedName] = useState<string | null>(null);
  const [added, setAdded] = useState<{ cardId: string; name: string }[]>([]);
  const scan = {
    review,
    setRunDeck: mockSetRunDeck,
    auth,
    signInUrl: "/api/auth/signin",
    collectionName,
    addsTo: review && collectionName !== null ? "your review list" : collectionName,
    adding: false,
    addError: null,
    undoing: false,
    undoError: null,
    addedName,
    added,
    add: (match: { id: string; name: string }, extra?: unknown) => {
      if (extra) mockAdd(match, extra);
      else mockAdd(match);
      setAdded((list) => [...list, { cardId: match.id, name: match.name }]);
      setAddedName(match.name);
      return Promise.resolve(true);
    },
    undo: () => {
      mockUndo(added[added.length - 1]);
      setAdded((list) => list.slice(0, -1));
      setAddedName(null);
    },
    remove: (cardId: string) => {
      mockRemove(cardId);
      setAdded((list) => {
        const index = list.map((entry) => entry.cardId).lastIndexOf(cardId);
        return index === -1 ? list : [...list.slice(0, index), ...list.slice(index + 1)];
      });
      setAddedName(null);
      return Promise.resolve(true);
    },
    clearAdded: () => setAddedName(null),
  } as unknown as ScanCollection;
  return (
    <AiScanner scan={scan} onUnavailable={onUnavailable} timing={timing} debug={debug} deckRunV2={deckRunV2} />
  );
}

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

// ---- Vibration and Web Audio ----

const mockVibrate = jest.fn(() => true);
const mockTones: number[] = [];

class FakeAudioContext {
  state = "running";
  currentTime = 0;
  destination = {};
  resume() {
    return Promise.resolve();
  }
  createOscillator() {
    return {
      type: "sine",
      frequency: { setValueAtTime: (hz: number) => void mockTones.push(hz) },
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
    };
  }
  createGain() {
    return {
      gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined },
      connect: () => undefined,
    };
  }
}

const shockOcr: CardOcrResult = {
  name: "Shock",
  collector: {
    collectorNumber: "159",
    setCode: "m21",
    lang: "en",
    rarity: "C",
    total: "274",
    foilMark: "nonfoil",
  },
  rawTitle: "Shock",
  rawCollector: "159/274 C\nM21 • EN",
};

/** Two Bolt printings with the same art and no collector line read: not sure which. */
function makeUnsure() {
  mockOcrRead.mockResolvedValue({ ...boltOcr, collector: null });
  mockFetch.mockResolvedValue({
    matches: [
      { card: bolt2xm, face: 0, similarity: 0.84 },
      { card: bolt, face: 0, similarity: 0.83 },
    ],
    printing: null,
  });
}

/** Like makeUnsure, but the looks can't agree which printing it is. */
function makeWobbly() {
  mockOcrRead.mockResolvedValue({ ...boltOcr, collector: null });
  let look = 0;
  mockFetch.mockImplementation(() => {
    look += 1;
    const [first, second] = look % 2 ? [bolt2xm, bolt] : [bolt, bolt2xm];
    return Promise.resolve({
      matches: [
        { card: first, face: 0, similarity: 0.84 },
        { card: second, face: 0, similarity: 0.83 },
      ],
      printing: null,
    });
  });
}

/** Same art, no set read, but the 2XM picture clearly closer: not sure, a good guess. */
function makeGuessable() {
  mockOcrRead.mockResolvedValue({ ...boltOcr, collector: null });
  mockFetch.mockResolvedValue({
    matches: [
      { card: bolt2xm, face: 0, similarity: 0.84 },
      { card: bolt, face: 0, similarity: 0.8 },
    ],
    printing: null,
  });
}

/** The next card in view is a Shock, read clearly. */
function makeShock() {
  mockOcrRead.mockResolvedValue(shockOcr);
  mockFetch.mockResolvedValue({ matches: [{ card: shock, face: 0, similarity: 0.9 }], printing: shock });
}

const cardInView = () => {
  mockState.detection = { quad, score: 0.95, source: "opencv" };
};
const cardGone = () => {
  mockState.detection = null;
};
/**
 * Stops at the first blurry look, so its "hold still" line stays up. The next
 * look hides it again within milliseconds, too fast to catch on a slow runner.
 * Returns the function that lets the scanner carry on.
 */
const pauseAfterFirstLook = () => {
  let carryOn: () => void = () => undefined;
  mockState.holdAfterLook = new Promise<void>((resolve) => {
    carryOn = () => resolve();
  });
  return carryOn;
};
/** The outline jumps (more than swapDistance) without the card leaving. */
const cardNudged = () => {
  mockState.detection = {
    quad: quad.map((p) => ({ x: p.x + 200, y: p.y })) as Detection["quad"],
    score: 0.95,
    source: "opencv",
  };
};

const lockedName = () => screen.queryByTestId("locked-name")?.textContent ?? null;

beforeEach(() => {
  jest.clearAllMocks();
  mockTones.length = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  setKnobs({});
  mockLook.sharpness = 1500;
  mockLook.card = "first";
  mockLook.oddLooks = 0;
  mockLook.textLooks = 0;
  (navigator as unknown as { vibrate?: unknown }).vibrate = mockVibrate;
  (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  mockState.status = readyStatus;
  mockState.detection = null;
  mockState.detectorLoad = null;
  mockState.detectCalls = 0;
  mockState.holdAfterLook = null;
  mockCaptureCard.mockResolvedValue(capture);
  mockOcrRead.mockResolvedValue(boltOcr);
  mockFetch.mockResolvedValue({
    matches: [
      { card: bolt2xm, face: 0, similarity: 0.84 },
      { card: bolt, face: 0, similarity: 0.83 },
      { card: shock, face: 0, similarity: 0.4 },
    ],
    printing: bolt,
  });
});

describe("AiScanner", () => {
  test("shows a loading message while the models download, with no Capture button", async () => {
    mockState.detectorLoad = () => new Promise(() => undefined); // never finishes

    render(<Harness />);

    expect((await screen.findByRole("status")).textContent).toMatch(
      /Loading the card scanner \(about 12 MB, once\)/,
    );
    expect(screen.queryByRole("button", { name: "Capture" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scan now" })).toBeNull();
  });

  test("waits for the server status before loading anything", () => {
    mockState.status = { isLoading: true, isError: false };

    render(<Harness />);

    expect(screen.getByText("Checking the card scanner...")).toBeTruthy();
  });

  test("still scans by the printed text when the server has no image index yet", async () => {
    mockState.status = {
      data: { enabled: true, modelId: EMBED_MODEL.id, indexed: 0 },
      isLoading: false,
      isError: false,
    };
    const onUnavailable = jest.fn();
    const detectorLoad = jest.fn(() => new Promise(() => undefined));
    mockState.detectorLoad = detectorLoad;

    render(<Harness onUnavailable={onUnavailable} debug />);

    await waitFor(() => expect(detectorLoad).toHaveBeenCalled());
    // The note on how it reads without pictures is for the debug view only.
    expect(screen.getByText(/No card pictures are indexed yet/)).toBeTruthy();
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  test("falls back when the index was built with another model", async () => {
    mockState.status = {
      data: { enabled: true, modelId: "some-older-model", indexed: 500 },
      isLoading: false,
      isError: false,
    };
    const onUnavailable = jest.fn();

    render(<Harness onUnavailable={onUnavailable} />);

    await waitFor(() => expect(onUnavailable).toHaveBeenCalledTimes(1));
  });

  test("falls back when the detector can't load", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockState.detectorLoad = () => Promise.reject(new Error("WebAssembly is not supported"));
    const onUnavailable = jest.fn();

    render(<Harness onUnavailable={onUnavailable} />);

    await waitFor(() => expect(onUnavailable).toHaveBeenCalledTimes(1));
    expect(onUnavailable).toHaveBeenCalledWith(
      expect.stringMatching(/didn't load/),
      expect.stringMatching(/card finder: WebAssembly is not supported/),
    );
  });

  test("a confident scan locks on, signals and adds the card by itself", async () => {
    cardInView();
    render(<Harness />);
    // A tap anywhere on the scanner lets the browser play sound.
    fireEvent.pointerDown(await screen.findByText("Auto add when sure"));

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    // The OCR'd set and number pick the M11 printing over the 2XM one.
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "bolt-m11", name: "Lightning Bolt" }));
    expect(within(screen.getByTestId("lock-banner")).getByText("M11 #149 · EN")).toBeTruthy();
    expect(screen.getByText("Added Lightning Bolt to Burn.")).toBeTruthy();

    // The signal: a buzz, a two-note chime and a green flash.
    expect(mockVibrate).toHaveBeenCalledWith(LOCK_VIBRATION_MS);
    expect(mockTones).toHaveLength(2);
    expect(screen.getByTestId("lock-flash")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("lock-flash")).toBeNull());

    // No matches list to pick from: it was sure.
    expect(screen.queryByRole("button", { name: /Lightning Bolt 2XM/ })).toBeNull();

    expect(mockCaptureCard).toHaveBeenCalledTimes(1);
    const [frames, , options] = mockCaptureCard.mock.calls[0] as [unknown[], unknown, unknown];
    expect(frames).toHaveLength(3);
    expect(options).toEqual({ allowGuideFallback: false });
    expect(mockFetch).toHaveBeenCalledWith({
      embedding: [0.6, 0.8],
      modelId: EMBED_MODEL.id,
      limit: 20,
      printing: { set: "m11", collectorNumber: "149", name: "Lightning Bolt", lang: "en" },
    });
  });

  test("keeps no photo: no data URL is made outside the debug view", async () => {
    cardInView();
    render(<Harness />);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockDataUrl).not.toHaveBeenCalled();
    expect(screen.queryByAltText("Flattened card sent to the matcher")).toBeNull();
  });

  test("live frames are grabbed small, and captures only as big as the card needs", async () => {
    cardInView();
    render(<Harness />);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    const sizes = mockGrab.mock.calls.map((call) => call[0]);
    expect(sizes).toContain(640);
    // The card is 280 px tall in a 640 px wide frame: small, so full size.
    expect(sizes).toContain(1920);
    expect(mockCanvasToRgba).toHaveBeenCalledWith(mockCanvas, 1920);
  });

  test("the same card sitting there, or nudged, is never added twice", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    // Still sitting there: no new scan.
    await wait(200);
    expect(mockCaptureCard).toHaveBeenCalledTimes(1);

    // Nudged across the frame without leaving it: scanned again, same card,
    // nothing added.
    cardNudged();
    await waitFor(() => expect(mockCaptureCard).toHaveBeenCalledTimes(2));
    await wait(50);
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Added Lightning Bolt to Burn.")).toBeTruthy();
  });

  test("once the card leaves, the next card is scanned and added", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    cardGone();
    await wait(100);
    // The last add stays on screen (with Undo) while waiting for the next card.
    expect(lockedName()).toBe("Lightning Bolt");

    makeShock();
    cardInView();
    await waitFor(() => expect(lockedName()).toBe("Shock"));
    expect(mockAdd).toHaveBeenCalledTimes(2);
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "shock-m21" }));
    expect(screen.getByText("Added Shock to Burn.")).toBeTruthy();
    expect(mockVibrate).toHaveBeenCalledTimes(2);
  });

  test("another copy of the same card, put down after the first was taken away, is added too", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    cardGone();
    await wait(100);
    cardInView();
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(2));
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "bolt-m11" }));
  });

  test("not sure: looks again a few times, then shows the matches to pick from", async () => {
    makeUnsure();
    cardInView();
    render(<Harness />);

    await screen.findByText(/Not sure about this one/);
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SCAN_ATTEMPTS);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockVibrate).not.toHaveBeenCalled();
    expect(lockedName()).toBeNull();

    const top = screen.getByRole("button", { name: /Lightning Bolt 2XM #141 · EN/ });
    expect(top.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Lightning Bolt M11 #149 · EN/ })).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledWith(expect.objectContaining({ printing: { name: "Lightning Bolt" } }));

    // It gave up on this card: no more scans while it sits there.
    await wait(150);
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SCAN_ATTEMPTS);

    // The user picks and adds it by hand.
    fireEvent.click(screen.getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Lightning Bolt to Burn" }));
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "bolt-m11" }));
  });

  test("blurry text is never trusted: it refocuses and looks again, and adds once the text is sharp", async () => {
    mockLook.sharpness = 120;
    cardInView();
    render(<Harness />);

    await screen.findByTestId("scan-soft");
    await waitFor(() => expect(mockCaptureCard.mock.calls.length).toBeGreaterThanOrEqual(2));
    // Every read said Lightning Bolt M11, but the text was blurry.
    expect(mockAdd).not.toHaveBeenCalled();
    expect(lockedName()).toBeNull();

    mockLook.sharpness = 1500;
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("scan-soft")).toBeNull();
  });

  test("blurry the whole time: shows the matches to pick from and never adds on its own", async () => {
    mockLook.sharpness = 120;
    cardInView();
    render(<Harness />);

    await screen.findByText(/Not sure about this one/, undefined, { timeout: 3000 });
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SOFT_LOOKS + MAX_SCAN_ATTEMPTS);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  test("the sharpness bar is a knob: lowered for this tab, the same blurry card is added", async () => {
    mockLook.sharpness = 120;
    setKnobs({ TEXT_SHARPNESS_MIN: 100 });
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockCaptureCard).toHaveBeenCalledTimes(1);
  });

  test("a different card swapped into the same spot, without leaving the frame, is scanned and added", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    // Same outline, never gone: only what's on it changed.
    makeShock();
    mockLook.card = "second";
    await waitFor(() => expect(lockedName()).toBe("Shock"));
    expect(mockAdd).toHaveBeenCalledTimes(2);
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "shock-m21" }));
  });

  test("a card held still that looks different for a moment isn't scanned again", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    expect(mockCaptureCard).toHaveBeenCalledTimes(1);

    // The outline wobbles or the lens refocuses: two odd looks, then the
    // same card again. That's not a swap, so no rescan (rescanning the card
    // in hand over and over is what tore the preview on a phone).
    mockLook.oddLooks = 2;
    await waitFor(() => expect(mockLook.oddLooks).toBe(0));
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    expect(mockCaptureCard).toHaveBeenCalledTimes(1);
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  test("unsure at first, sure on a second look: locks and adds once", async () => {
    mockOcrRead.mockResolvedValueOnce({ ...boltOcr, collector: null });
    mockFetch.mockResolvedValueOnce({
      matches: [
        { card: bolt2xm, face: 0, similarity: 0.84 },
        { card: bolt, face: 0, similarity: 0.83 },
      ],
      printing: null,
    });
    cardInView();
    render(<Harness />);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockCaptureCard).toHaveBeenCalledTimes(2);
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Not sure about this one/)).toBeNull();
  });

  test("with review on, a card every look agreed on goes on the list as pretty sure", async () => {
    // Arrange
    makeUnsure();
    cardInView();

    // Act
    render(<Harness review />);

    // Assert
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    const [added, extra] = mockAdd.mock.calls[0] as [{ id: string }, { guess?: { tier: string } }];
    expect(added.id).toBe("bolt-2xm");
    expect(extra.guess?.tier).toBe("prettySure");
    expect(screen.getByTestId("locked-guess").textContent).toBe("Pretty sure");
    expect(screen.getByTestId("deck-run-pile-note").textContent).toMatch(/Check it in the review list/);
    expect(screen.getByText(/to your review list/)).toBeTruthy();
  });

  test("with review on, looks that can't agree still show the matches to pick from", async () => {
    // Arrange
    makeWobbly();
    cardInView();

    // Act
    render(<Harness review />);

    // Assert
    await screen.findByText(/Not sure about this one/);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  test("Undo takes the copy back out and shows the matches to pick the right one", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(mockUndo).toHaveBeenCalledTimes(1);
    expect(mockUndo).toHaveBeenCalledWith(expect.objectContaining({ cardId: "bolt-m11" }));
    expect(screen.getByText(/Took it back out/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByRole("button", { name: /Lightning Bolt 2XM #141/ })).toBeTruthy();

    // The card is still there: it isn't scanned and added again by itself.
    await wait(150);
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  test("Rescan takes the copy back out and looks at the card in view again", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));

    makeShock(); // this time it reads as a Shock
    fireEvent.click(screen.getByRole("button", { name: "Rescan" }));
    expect(mockUndo).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(lockedName()).toBe("Shock"));
    expect(mockCaptureCard).toHaveBeenCalledTimes(2);
    expect(mockAdd).toHaveBeenCalledTimes(2);
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "shock-m21" }));
  });

  test("Rescan from the matches list tries the card again", async () => {
    makeUnsure();
    cardInView();
    render(<Harness />);
    await screen.findByText(/Not sure about this one/);
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SCAN_ATTEMPTS);

    mockOcrRead.mockResolvedValue(boltOcr);
    mockFetch.mockResolvedValue({ matches: [{ card: bolt, face: 0, similarity: 0.9 }], printing: bolt });
    fireEvent.click(screen.getByRole("button", { name: "Rescan" }));

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SCAN_ATTEMPTS + 1);
    expect(mockUndo).not.toHaveBeenCalled();
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  test("signed out: locks onto the card and selects it, but adds nothing", async () => {
    cardInView();
    render(<Harness auth="signed-out" />);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockVibrate).toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Lightning Bolt M11 #149/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  test("signed in with no collection: adds nothing", async () => {
    cardInView();
    render(<Harness collectionName={null} />);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockAdd).not.toHaveBeenCalled();
    expect(screen.getByText("Pick or create a collection to add this card.")).toBeTruthy();
  });

  test("with Auto add off it locks and waits for Add, and remembers the setting", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Auto add when sure" }));
    expect(window.localStorage.getItem("magic-vault:scan:auto-add")).toBe("off");
    cardInView();

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add Lightning Bolt to Burn" }));
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  test("the Auto add and Sound settings start from what was remembered", async () => {
    window.localStorage.setItem("magic-vault:scan:auto-add", "off");
    window.localStorage.setItem("magic-vault:scan:sound", "off");
    render(<Harness />);

    expect((await screen.findByRole<HTMLInputElement>("checkbox", { name: "Auto add when sure" })).checked).toBe(
      false,
    );
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Sound" }).checked).toBe(false);
  });

  test("with Sound off it still buzzes and flashes, but plays no chime", async () => {
    render(<Harness />);
    const sound = await screen.findByRole("checkbox", { name: "Sound" });
    fireEvent.pointerDown(sound);
    fireEvent.click(sound);
    expect(window.localStorage.getItem("magic-vault:scan:sound")).toBe("off");
    cardInView();

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(mockVibrate).toHaveBeenCalled();
    expect(mockTones).toHaveLength(0);
  });

  test("offers Scan now when no card outline shows up for a while", async () => {
    render(<Harness />);

    const scanNow = await screen.findByRole("button", { name: "Scan now" });
    fireEvent.click(scanNow);

    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect((mockCaptureCard.mock.calls[0] as unknown[])[2]).toEqual({ allowGuideFallback: true });
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });

  test("Scan now says so when there's no card in the picture", async () => {
    mockCaptureCard.mockResolvedValue(null);
    render(<Harness />);

    fireEvent.click(await screen.findByRole("button", { name: "Scan now" }));

    expect(await screen.findByText(/Couldn't find a card in the picture/)).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test("an outline under the lock bar isn't treated as a card", async () => {
    // Like the skewed guess the corner model made at 0.56 on Mat's mat.
    setKnobs({ DETECT_MIN_SCORE: 0.6 });
    mockState.detection = { quad, score: 0.56, source: "pose" };
    render(<Harness />);

    await wait(600);
    expect(screen.queryByTestId("card-outline")).toBeNull();
    expect(mockCaptureCard).not.toHaveBeenCalled();

    mockState.detection = { quad, score: 0.9, source: "pose" };
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
  });

  test("debug mode is off by default: no corner overlay or debug panel", async () => {
    cardInView();
    render(<Harness />);

    expect(await screen.findByTestId("card-outline")).toBeTruthy();
    expect(screen.queryByTestId("debug-overlay")).toBeNull();
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(screen.queryByText("Debug: what the scanner saw")).toBeNull();
  });

  test("debug mode labels the raw corners with the detector and its score", async () => {
    mockState.detection = { quad, score: 0.87, source: "pose" };

    render(<Harness debug />);

    await waitFor(() => expect(screen.getByTestId("debug-detector").textContent).toMatch(/^pose 0\.87/));
    const overlay = screen.getByTestId("debug-overlay");
    for (const label of ["TL", "TR", "BR", "BL"]) expect(within(overlay).getByText(label)).toBeTruthy();

    mockState.detection = null;
    await waitFor(() => expect(screen.getByTestId("debug-detector").textContent).toBe("no card"));
    expect(within(overlay).queryByText("TL")).toBeNull();
  });

  test("the debug panel shows the flattened card and breaks the top candidates down signal by signal", async () => {
    cardInView();
    render(<Harness debug />);
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));

    expect(screen.getByAltText("Flattened card sent to the matcher")).toBeTruthy();
    expect(screen.getByText(/Raw collector OCR/).textContent).toContain("M11");
    expect(screen.getByText(/Ranking:/).textContent).toContain("confident");

    const breakdown = screen.getByTestId("debug-signals");
    const candidates = within(breakdown).getAllByTestId("debug-candidate");
    expect(candidates).toHaveLength(3);

    // Top pick: the M11 Bolt, with each cue it was judged on.
    const top = candidates[0]!;
    expect(top.textContent).toContain("M11 #149");
    expect(top.textContent).toMatch(/finish nonfoil/);
    const rows = within(top)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    expect(rows.map((cells) => cells[0])).toEqual(["image", "name", "collector", "rarity"]);
    const collectorRow = rows.find((cells) => cells[0] === "collector")!;
    expect(collectorRow[1]).toBe("1.00");
    expect(collectorRow[3]).toMatch(/m11 #149 matches/);
  });
});

describe("deck run", () => {
  test("times the run, adds sure cards even with Auto add off, and piles up unsure ones to check later", async () => {
    mockRunCards.length = 0;
    mockRunCards.push({
      id: "bolt-m11",
      name: "Lightning Bolt",
      mana_cost: "{R}",
      cmc: 1,
      type_line: "Instant",
      colors: ["R"],
      artist: "Christopher Moeller",
      rarity: "common",
      finishes: ["nonfoil"],
      frame_effects: [],
      promo_types: [],
      border_color: "black",
      card_faces: null,
      prices: { usd: "1.50" },
    });
    render(<Harness />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Auto add when sure" }));
    fireEvent.click(screen.getByRole("button", { name: "Start deck run" }));
    expect((await screen.findByTestId("deck-run-timer")).textContent).toBe("0:00");
    // No deck yet: it's made with the first card.
    expect(mockDeckCreate).not.toHaveBeenCalled();

    // A sure card is added though Auto add is off, to the collection and the
    // deck, made now and named for today.
    cardInView();
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockDeckCreate).toHaveBeenCalledTimes(1));
    const [created] = mockDeckCreate.mock.calls[0] ?? [];
    expect(created?.name).toMatch(/^Deck run, /);
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("1 of 100"));
    expect(screen.getByTestId("deck-run-value").textContent).toBe("$1.50");
    await waitFor(() =>
      expect(mockDeckAdd).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt-m11", board: "main" }),
    );
    // Only time, cards, pace and value while running.
    expect(screen.queryByTestId("deck-run-pips")).toBeNull();
    expect(screen.queryByTestId("deck-run-check-later")).toBeNull();

    // An unsure card goes to the pile: no pick list, and the run keeps going.
    cardGone();
    await wait(100);
    makeWobbly();
    cardInView();
    await screen.findByTestId("deck-run-pile-note");
    expect(screen.queryByText(/Not sure about this one/)).toBeNull();
    expect(mockAdd).toHaveBeenCalledTimes(1);

    // At the end, the pile is sorted out by tapping the right printing.
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("deck-run-summary").textContent).toMatch(/^1 card in 0:0\d$/);
    expect(screen.getByTestId("deck-run-pips").textContent).toBe("Pips: 1 red");
    expect(screen.getByTestId("deck-run-check-later").textContent).toBe("1");
    expect(screen.getByTestId("deck-run-guesses").textContent).toBe("0");
    fireEvent.click(within(screen.getByTestId("deck-run-pile")).getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "bolt-m11" }));
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("2 of 100"));
    expect(screen.queryByTestId("deck-run-pile")).toBeNull();
    await waitFor(() => expect(mockDeckAdd).toHaveBeenCalledTimes(2));

    // The commander moves to the commander board.
    fireEvent.change(screen.getByTestId("deck-run-commander"), { target: { value: "bolt-m11" } });
    await waitFor(() =>
      expect(mockDeckMove).toHaveBeenCalledWith({
        deckId: "deck-1",
        cardId: "bolt-m11",
        from: "main",
        to: "commander",
        count: 1,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "Start deck run" })).toBeTruthy();
  });

  test("Undo during a run takes the card off the count and out of the deck", async () => {
    mockRunCards.length = 0;
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    cardInView();
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("1 of 100"));
    await waitFor(() => expect(mockDeckAdd).toHaveBeenCalledTimes(1));
    fireEvent.click(within(screen.getByTestId("lock-banner")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("0 of 100"));
    await waitFor(() =>
      expect(mockDeckRemove).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt-m11", board: "main" }),
    );
  });

  test("a run can build a deck you already have", async () => {
    // Arrange
    mockRunCards.length = 0;
    mockDecks.splice(0, mockDecks.length, { id: "elves", name: "Elves", cardCount: 12 });
    render(<Harness />);

    // Act
    fireEvent.change(await screen.findByRole("combobox", { name: "Deck to build" }), { target: { value: "elves" } });
    fireEvent.click(screen.getByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    cardInView();

    // Assert
    await waitFor(() =>
      expect(mockDeckAdd).toHaveBeenCalledWith({ deckId: "elves", cardId: "bolt-m11", board: "main" }),
    );
    expect(mockDeckCreate).not.toHaveBeenCalled();
    expect(screen.getByText("Deck run into Elves")).toBeTruthy();
    mockDecks.length = 0;
  });

  test("a good guess goes in marked as a guess, and one tap swaps it", async () => {
    // Arrange: same art, no set read, and the 2XM picture a little closer.
    // Not sure, but a good guess.
    mockRunCards.length = 0;
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeGuessable();

    // Act
    cardInView();

    // Assert: after its looks, the guess went in.
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    const [added, extra] = mockAdd.mock.calls[0] as [{ id: string; finish?: string }, { guess?: { tier: string } }];
    expect(added).toMatchObject({ id: "bolt-2xm", finish: "nonfoil" });
    expect(extra.guess?.tier).toBe("prettySure");
    expect(screen.getByTestId("locked-guess").textContent).toBe("Pretty sure");
    const lastGuess = screen.getByTestId("deck-run-last-guess");
    // Every look picked the 2XM one, so it's pretty sure.
    expect(lastGuess.textContent).toMatch(/Pretty sure: Lightning Bolt/);
    await waitFor(() =>
      expect(mockDeckAdd).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt-2xm", board: "main" }),
    );

    // Act: it was the M11 one.
    fireEvent.click(within(lastGuess).getByRole("button", { name: /Lightning Bolt M11 #149/ }));

    // Assert: swapped in the collection and the deck, still one card.
    await waitFor(() => expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "bolt-m11" })));
    expect(mockRemove).toHaveBeenCalledWith("bolt-2xm");
    await waitFor(() =>
      expect(mockDeckRemove).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt-2xm", board: "main" }),
    );
    await waitFor(() =>
      expect(mockDeckAdd).toHaveBeenCalledWith({ deckId: "deck-1", cardId: "bolt-m11", board: "main" }),
    );
    expect(screen.getByTestId("deck-run-count").textContent).toBe("1 of 100");
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("deck-run-guesses").textContent).toBe("1 (1 fixed)");
  });

  test("with review on, a run makes no deck until Add all, and the commander is picked in review", async () => {
    // Arrange
    mockRunCards.length = 0;
    render(<Harness review />);

    // Act
    fireEvent.change(await screen.findByRole("textbox", { name: "New deck name" }), { target: { value: "Goblins" } });
    fireEvent.click(screen.getByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    cardInView();
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    await wait(50);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));

    // Assert
    expect(mockDeckCreate).not.toHaveBeenCalled();
    expect(mockDeckAdd).not.toHaveBeenCalled();
    expect(mockSetRunDeck).toHaveBeenCalledWith(expect.objectContaining({ id: null, name: "Goblins" }));
    expect(mockSetRunDeck).toHaveBeenLastCalledWith(null);
    expect(screen.getByTestId("deck-run-review-note").textContent).toMatch(/Add all/);
    expect(screen.queryByTestId("deck-run-commander")).toBeNull();
    expect(screen.queryByRole("link", { name: "Open deck" })).toBeNull();
  });

  test("Undo on a guess takes it out and puts it in check later", async () => {
    // Arrange
    mockRunCards.length = 0;
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeGuessable();
    cardInView();
    await screen.findByTestId("locked-guess");

    // Act
    fireEvent.click(within(screen.getByTestId("lock-banner")).getByRole("button", { name: "Undo" }));

    // Assert
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("0 of 100"));
    expect(mockRemove).toHaveBeenCalledWith("bolt-2xm");
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("deck-run-guesses").textContent).toBe("0");
    expect(screen.getByTestId("deck-run-check-later").textContent).toBe("1");
  });

  test("a card it has no idea about goes in check later as no idea", async () => {
    // Arrange: the no idea bar turned up in the tuning panel, over this
    // unsure card's best score.
    mockRunCards.length = 0;
    setKnobs({ NO_IDEA_SCORE: 2 });
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeUnsure();

    // Act
    cardInView();

    // Assert
    expect((await screen.findByTestId("deck-run-pile-note")).textContent).toMatch(/No idea/);
    expect(mockAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("deck-run-check-later").textContent).toBe("1 (1 no idea)");
  });

  test("signed out, a deck run can't start", async () => {
    render(<Harness auth="signed-out" />);
    expect((await screen.findByRole("button", { name: "Start deck run" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Sign in to start a deck run.")).toBeTruthy();
  });
});

describe("deck run with deck run v2 off (as before)", () => {
  test("Start asks for no deck, and a card goes in the collection only", async () => {
    // Arrange
    mockRunCards.length = 0;
    render(<Harness deckRunV2={false} />);

    // Act
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    cardInView();

    // Assert
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("1 of 100"));
    expect(screen.queryByRole("combobox", { name: "Deck to build" })).toBeNull();
    expect(screen.getByText("Deck run into Burn")).toBeTruthy();
    // Today's live numbers, check later count included.
    expect(screen.getByTestId("deck-run-check-later").textContent).toBe("0");
    await wait(50);
    expect(mockDeckCreate).not.toHaveBeenCalled();
    expect(mockDeckAdd).not.toHaveBeenCalled();
    expect(mockSetRunDeck).not.toHaveBeenCalled();
  });

  test("an unsure card goes to check later after its looks, even when every look agreed", async () => {
    // Arrange: with v2 on this would go in as "pretty sure".
    mockRunCards.length = 0;
    render(<Harness deckRunV2={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeUnsure();

    // Act
    cardInView();

    // Assert
    await waitFor(() => expect(screen.getByTestId("deck-run-check-later").textContent).toBe("1"));
    expect(mockCaptureCard).toHaveBeenCalledTimes(MAX_SCAN_ATTEMPTS);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(screen.queryByTestId("locked-guess")).toBeNull();
    expect(screen.getByTestId("deck-run-pile-note").textContent).toMatch(/so it's in check later/);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.queryByTestId("deck-run-guesses")).toBeNull();
    expect(screen.getByTestId("deck-run-pile")).toBeTruthy();
  });

  test("with review on, plain scanning makes no guesses either", async () => {
    // Arrange
    makeUnsure();
    cardInView();

    // Act
    render(<Harness review deckRunV2={false} />);

    // Assert
    await screen.findByText(/Not sure about this one/);
    expect(mockAdd).not.toHaveBeenCalled();
  });
});

describe("training log (debug view only)", () => {
  const log = () => readScanLog();

  test("a card picked from the list is logged once, with what each candidate scored", async () => {
    makeUnsure();
    cardInView();
    render(<Harness debug />);
    await screen.findByText(/Not sure about this one/);

    fireEvent.click(screen.getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Lightning Bolt to Burn" }));
    expect(log()).toHaveLength(1);
    expect(log()[0]).toMatchObject({ how: "picked", chosen: "bolt-m11", confident: false });
    expect(log()[0]!.candidates.map((c) => c.id)).toContain("bolt-2xm");
    expect(log()[0]!.candidates[0]!.cues).toHaveProperty("name");
  });

  test("an added card that's undone is marked, so it doesn't teach anything", async () => {
    cardInView();
    render(<Harness debug />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    expect(log()[0]).toMatchObject({ how: "auto", chosen: "bolt-m11", confident: true });
    // What each part read, for the part-by-part report card.
    expect(log()[0]!.reads).toMatchObject({ name: "Lightning Bolt", set: "m11", number: "149", foil: "nonfoil" });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(log()[0]!.undone).toBe(true);
  });

  test("a card picked from the check later pile is logged too, with what each part read", async () => {
    // Arrange: an unsure card goes in a deck run's pile (the first deck run,
    // which doesn't guess).
    mockRunCards.length = 0;
    render(<Harness debug deckRunV2={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    makeUnsure();
    cardInView();
    await screen.findByTestId("deck-run-pile-note");
    expect(log()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));

    // Act
    fireEvent.click(within(screen.getByTestId("deck-run-pile")).getByRole("button", { name: /Lightning Bolt M11 #149/ }));

    // Assert
    await waitFor(() => expect(log()).toHaveLength(1));
    expect(log()[0]).toMatchObject({ how: "picked", chosen: "bolt-m11", confident: false });
    expect(log()[0]!.reads?.name).toBe("Lightning Bolt");
  });

  test("a deck run guess is logged as not sure, and fixing it fixes its entry", async () => {
    // Arrange
    mockRunCards.length = 0;
    render(<Harness debug />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeGuessable();
    cardInView();
    await waitFor(() => expect(log()).toHaveLength(1));
    expect(log()[0]).toMatchObject({ how: "auto", chosen: "bolt-2xm", confident: false });

    // Act: it was the M11 one.
    const lastGuess = screen.getByTestId("deck-run-last-guess");
    fireEvent.click(within(lastGuess).getByRole("button", { name: /Lightning Bolt M11 #149/ }));

    // Assert: same entry, now the right card, so it teaches the right thing.
    await waitFor(() => expect(log()[0]).toMatchObject({ chosen: "bolt-m11", relabelledFrom: "bolt-2xm" }));
    expect(log()).toHaveLength(1);
  });

  test("a deck run guess undone into the pile stops counting, and its pick is logged on its own", async () => {
    // Arrange
    mockRunCards.length = 0;
    render(<Harness debug />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");
    makeGuessable();
    cardInView();
    await screen.findByTestId("locked-guess");

    // Act
    fireEvent.click(within(screen.getByTestId("lock-banner")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("0 of 100"));

    // Assert
    expect(log()).toHaveLength(1);
    expect(log()[0]!.undone).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    fireEvent.click(within(screen.getByTestId("deck-run-pile")).getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    await waitFor(() => expect(log()).toHaveLength(2));
    expect(log()[1]).toMatchObject({ how: "picked", chosen: "bolt-m11" });
  });

  test("nothing is logged outside the debug view", async () => {
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(mockAdd).toHaveBeenCalledTimes(1));
    expect(log()).toEqual([]);
  });

  test("the tuning panel changes a knob for this tab only, and puts it back", async () => {
    render(<Harness debug />);
    const margin = await screen.findByLabelText("Lead over the next card it needs");
    fireEvent.change(margin, { target: { value: "0.2" } });
    expect(knobs.CONFIDENT_MARGIN).toBe(0.2);
    expect(JSON.parse(window.sessionStorage.getItem(KNOBS_KEY) ?? "{}")).toEqual({ CONFIDENT_MARGIN: 0.2 });
    expect(screen.getByText(/Tune the scorecard \(1 changed\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Put them all back" }));
    expect(knobs.CONFIDENT_MARGIN).toBe(DEFAULT_KNOBS.CONFIDENT_MARGIN);
    expect(window.sessionStorage.getItem(KNOBS_KEY)).toBeNull();
  });
});

describe("snap mode", () => {
  const SNAP_KEY = "magic-vault:scan:snap";
  const snapOn = () => window.localStorage.setItem(SNAP_KEY, "on");
  const items = () => screen.queryAllByTestId("snap-item");
  const statuses = () => items().map((item) => item.getAttribute("data-status"));
  const queue = () => screen.getByTestId("snap-queue");

  /** Holds every server match until let go, so a snap stays "being worked out". */
  function holdMatches() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const answers = {
      bolt: { matches: [{ card: bolt, face: 0, similarity: 0.9 }], printing: bolt },
      shock: { matches: [{ card: shock, face: 0, similarity: 0.9 }], printing: shock },
    };
    mockFetch.mockImplementation(async (input: { printing?: { name?: string } }) => {
      await gate;
      return input.printing?.name === "Shock" ? answers.shock : answers.bolt;
    });
    return () =>
      act(() => {
        release();
        return Promise.resolve();
      });
  }

  test("snaps a sharp card with the okay signal and queues it before it's worked out", async () => {
    // Arrange
    snapOn();
    const release = holdMatches();
    cardInView();

    // Act
    render(<Harness />);
    await waitFor(() => expect(items()).toHaveLength(1));

    // Assert: signalled and queued, nothing added yet.
    expect(mockVibrate).toHaveBeenCalledWith(LOCK_VIBRATION_MS);
    expect(screen.getByTestId("lock-flash")).toBeTruthy();
    expect(statuses()[0]).toMatch(/queued|identifying/);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(lockedName()).toBeNull();
    expect(within(items()[0]!).getByAltText("The card as snapped")).toBeTruthy();

    // Once it's worked out, the sure card is added.
    await release();
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "bolt-m11" }));
    expect(within(items()[0]!).getByTestId("snap-name").textContent).toBe("Lightning Bolt");
    expect(screen.getByTestId("snap-summary").textContent).toBe("1 snapped, 1 added, 0 to check, 0 missed");
    // The hands-free banner isn't used here.
    expect(screen.queryByTestId("lock-banner")).toBeNull();
  });

  test("a blurry card: it says hold still (the numbers only in the debug view), then snaps the sharpest picture but waits for a tap", async () => {
    // Arrange
    snapOn();
    mockLook.sharpness = 120;
    cardInView();
    const carryOn = pauseAfterFirstLook();

    // Act
    render(<Harness debug />);

    // Assert: it tells you why it's waiting.
    // (A longer wait than the default second: CI's runner can be slow to get the first soft look in.)
    expect((await screen.findByTestId("scan-soft", undefined, { timeout: 5000 })).textContent).toBe(
      "Hold still, getting a sharper picture (text sharpness 120, needs 150).",
    );
    // A couple of soft looks, then it snaps anyway and moves on.
    carryOn();
    await waitFor(() => expect(statuses()).toEqual(["unsure"]));
    expect(mockVibrate).toHaveBeenCalled();
    // The match was sure, but a soft picture is never added without a look.
    expect(mockAdd).not.toHaveBeenCalled();
    const item = items()[0]!;
    expect(within(item).getByText("The picture was a bit soft, so tap it to add.")).toBeTruthy();
    expect(screen.queryByTestId("scan-soft")).toBeNull();

    fireEvent.click(within(item).getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "bolt-m11" }));
  }, 20_000); // its first wait alone can take 5 s on a slow runner, the default test timeout


  test("outside the debug view the blurry-card line has no numbers", async () => {
    // Arrange
    snapOn();
    mockLook.sharpness = 120;
    cardInView();
    pauseAfterFirstLook();

    // Act
    render(<Harness />);

    // Assert
    expect((await screen.findByTestId("scan-soft", undefined, { timeout: 5000 })).textContent).toBe(
      "Hold still, getting a sharper picture.",
    );
    // The wait above can take up to 5 s on a busy CI runner, so the test needs longer than Jest's 5 s default.
  }, 15_000);
  test("a card that sharpens up after a soft look is snapped and added on its own", async () => {
    // Arrange
    snapOn();
    mockLook.sharpness = 120;
    cardInView();
    mockLook.textLooks = 0;
    render(<Harness />);
    // A soft look has started (the "hold still" line can come and go too fast to catch).
    await waitFor(() => expect(mockLook.textLooks).toBeGreaterThan(0));

    // Act
    mockLook.sharpness = 1500;

    // Assert
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("scan-soft")).toBeNull();
  });

  test("the card left sitting there is snapped once; the next card put down is snapped too", async () => {
    // Arrange
    snapOn();
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(statuses()).toEqual(["added"]));

    // Act: it sits there...
    await wait(200);
    // Assert
    expect(items()).toHaveLength(1);
    expect(mockAdd).toHaveBeenCalledTimes(1);

    // ...then a Shock goes down in its place.
    cardGone();
    await wait(100);
    makeShock();
    cardInView();
    await waitFor(() => expect(statuses()).toEqual(["added", "added"]));
    // Newest first.
    expect(within(items()[0]!).getByTestId("snap-name").textContent).toBe("Shock");
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ id: "shock-m21" }));
  });

  test("says on screen why the card in view isn't snapped: already taken, waiting for the next", async () => {
    // Arrange
    snapOn();
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(statuses()).toEqual(["added"]));

    // Act: it sits there after the snap.
    const reason = await screen.findByTestId("scan-wait-reason");

    // Assert
    expect(reason.getAttribute("data-reason")).toBe("done");
    expect(reason.textContent).toMatch(/swap in the next card/);
    cardGone();
    await waitFor(() => expect(screen.queryByTestId("scan-wait-reason")).toBeNull());
  });

  test("snapping the next card while the last is still being worked out", async () => {
    // Arrange
    snapOn();
    const release = holdMatches();
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(items()).toHaveLength(1));

    // Act: swap in a Shock while the Bolt is still waiting on the server.
    mockOcrRead.mockResolvedValue(shockOcr);
    cardGone();
    await wait(100);
    cardInView();

    // Assert: snapped without waiting for the first.
    await waitFor(() => expect(items()).toHaveLength(2));
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockVibrate).toHaveBeenCalledTimes(2);

    await release();
    await waitFor(() => expect(statuses()).toEqual(["added", "added"]));
    expect(mockAdd.mock.calls.map(([match]) => (match as { id: string }).id)).toEqual(["bolt-m11", "shock-m21"]);
  });

  test("while a snap is being worked out, the camera is looked at far less often", async () => {
    // Arrange: ticks every 10 ms, but at most once a second while identifying.
    snapOn();
    const release = holdMatches();
    cardInView();
    render(<Harness timing={{ ...FAST, snapLiveGapMs: 1000 }} />);
    await waitFor(() => expect(statuses()).toEqual(["identifying"]));

    // Act
    const before = mockState.detectCalls;
    await wait(300);
    const during = mockState.detectCalls - before;
    await release();
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    const after = mockState.detectCalls;
    await wait(300);

    // Assert: about 30 looks in 300 ms when idle, at most one while busy.
    expect(during).toBeLessThanOrEqual(1);
    expect(mockState.detectCalls - after).toBeGreaterThan(5);
  });

  test("not sure: it offers the best guesses in the list, and picking one adds it", async () => {
    // Arrange
    snapOn();
    makeUnsure();
    cardInView();
    render(<Harness />);

    // Act
    await waitFor(() => expect(statuses()).toEqual(["unsure"]));

    // Assert: one look, no pick list under the camera, guesses in the queue.
    expect(mockCaptureCard).toHaveBeenCalledTimes(1);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(screen.queryByText(/Not sure about this one/)).toBeNull();
    expect(screen.getByTestId("snap-summary").textContent).toBe("1 snapped, 0 added, 1 to check, 0 missed");
    const item = items()[0]!;
    expect(within(item).getByText('Read as "Lightning Bolt"')).toBeTruthy();
    expect(within(item).getByRole("button", { name: /Lightning Bolt 2XM #141/ })).toBeTruthy();

    fireEvent.click(within(item).getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "bolt-m11" }));
  });

  test("no card found in the snap: says to put it back down, or find it by hand", async () => {
    // Arrange
    snapOn();
    mockCaptureCard.mockResolvedValue(null);
    cardInView();

    // Act
    render(<Harness />);
    await waitFor(() => expect(statuses()).toEqual(["missed"]));

    // Assert
    const item = items()[0]!;
    expect(within(item).getByText(/Put it back down to rescan/)).toBeTruthy();
    expect(within(item).getByRole("link", { name: "Find by hand" }).getAttribute("href")).toBe("/search");
    expect(screen.getByTestId("snap-summary").textContent).toBe("1 snapped, 0 added, 0 to check, 1 missed");
    expect(mockAdd).not.toHaveBeenCalled();
  });

  test("Undo is on the last add only, and takes it back out to pick again", async () => {
    // Arrange: a Bolt, then a Shock.
    snapOn();
    cardInView();
    render(<Harness />);
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    cardGone();
    await wait(100);
    makeShock();
    cardInView();
    await waitFor(() => expect(statuses()).toEqual(["added", "added"]));
    expect(within(queue()).getAllByRole("button", { name: "Undo" })).toHaveLength(1);

    // Act
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "Undo" }));

    // Assert
    expect(mockUndo).toHaveBeenCalledWith(expect.objectContaining({ cardId: "shock-m21" }));
    await waitFor(() => expect(statuses()).toEqual(["unsure", "added"]));
    expect(within(items()[0]!).getByText(/Took it back out/)).toBeTruthy();
    expect(within(items()[0]!).getByRole("button", { name: /Shock M21 #159/ })).toBeTruthy();
    // Now the Bolt's copy is the last one, so its Undo shows.
    expect(within(items()[1]!).getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  test("in a deck run, snap adds count, and an unsure snap goes in the check later pile", async () => {
    // Arrange
    mockRunCards.length = 0;
    snapOn();
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Start deck run" }));
    await screen.findByTestId("deck-run-timer");

    // Act
    cardInView();
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("1 of 100"));
    cardGone();
    await wait(100);
    makeUnsure();
    cardInView();
    await waitFor(() => expect(statuses()).toEqual(["unsure", "added"]));

    // Assert
    // Picking it from the pile at the end marks the snap added as well.
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("deck-run-check-later").textContent).toBe("1");
    fireEvent.click(within(screen.getByTestId("deck-run-pile")).getByRole("button", { name: /Lightning Bolt M11 #149/ }));
    await waitFor(() => expect(statuses()).toEqual(["added", "added"]));
    await waitFor(() => expect(screen.getByTestId("deck-run-count").textContent).toBe("2 of 100"));
    expect(screen.queryByTestId("deck-run-pile")).toBeNull();
  });

  test("a hiccup while working one out is tried once more with the same pictures", async () => {
    // Arrange
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    snapOn();
    mockCaptureCard.mockRejectedValueOnce(new Error("network blip"));
    cardInView();

    // Act
    render(<Harness />);

    // Assert
    await waitFor(() => expect(statuses()).toEqual(["added"]));
    expect(mockCaptureCard).toHaveBeenCalledTimes(2);
    const [first] = mockCaptureCard.mock.calls[0] as [unknown[]];
    const [second, , options] = mockCaptureCard.mock.calls[1] as [unknown[], unknown, unknown];
    expect(second).toBe(first);
    expect(options).toEqual({ allowGuideFallback: true });
  });

  test("with too many still waiting it holds off snapping, then catches up", async () => {
    // Arrange: nothing gets worked out until let go.
    snapOn();
    const release = holdMatches();
    render(<Harness />);
    await screen.findByTestId("snap-queue");

    // Act: as many cards as can wait, one after another, then one more.
    for (let n = 1; n <= MAX_WAITING_SNAPS; n++) {
      cardInView();
      await waitFor(() => expect(items()).toHaveLength(n));
      cardGone();
      await wait(60);
    }
    cardInView();

    // Assert: the last one waits its turn, and is snapped once there's room.
    expect((await screen.findByTestId("snap-backlog")).textContent).toContain(
      `${MAX_WAITING_SNAPS} cards still being worked out`,
    );
    await wait(60);
    expect(items()).toHaveLength(MAX_WAITING_SNAPS);
    await release();
    await waitFor(() => expect(items()).toHaveLength(MAX_WAITING_SNAPS + 1));
    await waitFor(() => expect(statuses().every((status) => status === "added")).toBe(true));
    expect(screen.queryByTestId("snap-backlog")).toBeNull();
  });

  test("off by default and remembered once switched on; off, nothing about it shows", async () => {
    // Arrange
    cardInView();
    render(<Harness />);

    // Act
    const toggle = await screen.findByTestId<HTMLInputElement>("snap-mode-toggle");

    // Assert: off, so the hands-free way runs as before.
    expect(toggle.checked).toBe(false);
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(screen.queryByTestId("snap-queue")).toBeNull();
    expect(mockDataUrl).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    expect(window.localStorage.getItem(SNAP_KEY)).toBe("on");
    expect(screen.getByTestId("snap-queue")).toBeTruthy();
    expect(lockedName()).toBeNull();
  });

  test("signed out, snap mode can't be switched on", async () => {
    // Arrange
    snapOn();
    cardInView();

    // Act
    render(<Harness auth="signed-out" />);

    // Assert: remembered as on, but it scans the usual way.
    expect((await screen.findByTestId<HTMLInputElement>("snap-mode-toggle")).disabled).toBe(true);
    await waitFor(() => expect(lockedName()).toBe("Lightning Bolt"));
    expect(screen.queryByTestId("snap-queue")).toBeNull();
  });
});

describe("userViewRequested", () => {
  test("only ?view=user asks for the regular view", () => {
    expect(userViewRequested("?view=user")).toBe(true);
    expect(userViewRequested("?collection=3&view=user")).toBe(true);
    expect(userViewRequested("")).toBe(false);
    expect(userViewRequested("?view=debug")).toBe(false);
  });
});
