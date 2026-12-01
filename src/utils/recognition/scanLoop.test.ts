import type { RecognitionCandidate, RecognitionResult, SignalEvidence, SignalName } from "./fuse";
import type { Quad } from "./geometry";
import {
  AUTO_ADD_MIN_SCORE,
  CAPTURE_MAX_SIDE,
  CAPTURE_MIN_SIDE,
  bestOf,
  captureMaxSide,
  looksAgree,
  runVerdict,
  stagedFinish,
  sureMatch,
} from "./scanLoop";
import { DEFAULT_KNOBS, setKnobs } from "./scoringConfig";

function candidate(id: string, score: number): RecognitionCandidate {
  return { card: { id }, score } as unknown as RecognitionCandidate;
}

function result(confident: boolean, ...scores: number[]): RecognitionResult {
  return { confident, candidates: scores.map((score, i) => candidate(`c${i}`, score)) };
}

function rect(x: number, y: number, w: number, h: number): Quad {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

describe("sureMatch", () => {
  test("is the top pick of a confident ranking", () => {
    expect(sureMatch(result(true, 1.2, 0.7))?.card.id).toBe("c0");
  });

  test("is null when the ranking isn't confident, is empty, or is missing", () => {
    expect(sureMatch(result(false, 1.2, 0.7))).toBeNull();
    expect(sureMatch(result(true))).toBeNull();
    expect(sureMatch(null)).toBeNull();
  });

  test("is null for a confident pick under the score floor", () => {
    expect(sureMatch(result(true, AUTO_ADD_MIN_SCORE - 0.01))).toBeNull();
    expect(sureMatch(result(true, AUTO_ADD_MIN_SCORE))).not.toBeNull();
  });
});

describe("runVerdict", () => {
  const cue = (signal: SignalName, agreement: number, quality = 0.9): SignalEvidence => ({
    signal,
    agreement,
    quality,
    detail: signal,
  });
  const look = (
    top: { score: number; signals: SignalEvidence[] },
    runnerUp: number | null,
    confident = false,
  ): RecognitionResult => ({
    confident,
    candidates: [
      { ...candidate("top", top.score), signals: top.signals },
      ...(runnerUp === null ? [] : [{ ...candidate("next", runnerUp), signals: [] }]),
    ] as RecognitionCandidate[],
  });

  afterEach(() => setKnobs({}));

  test("a sure look is sure", () => {
    // Arrange
    const sure = look({ score: 0.9, signals: [cue("image", 1), cue("name", 1)] }, 0.6, true);

    // Act
    const verdict = runVerdict(sure);

    // Assert
    expect(verdict.kind).toBe("sure");
  });

  test("a close lead with one cue agreeing is a good guess", () => {
    // Arrange
    const nearly = look({ score: 0.7, signals: [cue("image", 0.8), cue("name", 0.2)] }, 0.66);

    // Act
    const verdict = runVerdict(nearly);

    // Assert
    expect(verdict).toEqual({ kind: "guess", pick: nearly.candidates[0], tier: "guess" });
  });

  test("no cue agreeing, or too small a lead, stays unsure", () => {
    // Arrange
    const noCue = look({ score: 0.7, signals: [cue("image", 0.3), cue("rarity", 1)] }, 0.6);
    const tooClose = look({ score: 0.7, signals: [cue("image", 0.8)] }, 0.69);

    // Act
    const verdicts = [runVerdict(noCue), runVerdict(tooClose)];

    // Assert
    expect(verdicts.map((v) => v.kind)).toEqual(["unsure", "unsure"]);
  });

  test("a well-read cue against it is never a guess, however good the rest", () => {
    // Arrange
    const contradicted = look({ score: 0.8, signals: [cue("image", 1), cue("collector", -0.6)] }, 0.5);

    // Act
    const verdict = runVerdict(contradicted);

    // Assert
    expect(verdict.kind).toBe("unsure");
  });

  test("a badly read cue against it doesn't stop a guess", () => {
    // Arrange
    const shaky = look({ score: 0.7, signals: [cue("image", 0.8), cue("year", -0.5, 0.3)] }, 0.6);

    // Act
    const verdict = runVerdict(shaky);

    // Assert
    expect(verdict.kind).toBe("guess");
  });

  test("under the guess score it's unsure, under the no idea score it's no idea", () => {
    // Arrange
    const low = look({ score: DEFAULT_KNOBS.GUESS_MIN_SCORE - 0.01, signals: [cue("image", 0.8)] }, null);
    const lower = look({ score: DEFAULT_KNOBS.NO_IDEA_SCORE - 0.01, signals: [cue("image", 0.8)] }, null);

    // Act
    const verdicts = [runVerdict(low), runVerdict(lower), runVerdict(look({ score: 0, signals: [] }, null)), runVerdict(null)];

    // Assert
    expect(verdicts.map((v) => v.kind)).toEqual(["unsure", "noIdea", "noIdea", "noIdea"]);
  });

  test("reads the bars from the tuning panel", () => {
    // Arrange
    const nearly = look({ score: 0.7, signals: [cue("image", 0.8)] }, 0.66);
    setKnobs({ GUESS_SIGNALS: 2 });

    // Act
    const verdict = runVerdict(nearly);

    // Assert
    expect(verdict.kind).toBe("unsure");
  });
});

describe("runVerdict when every look picked the same card", () => {
  const cue = (signal: SignalName, agreement: number): SignalEvidence => ({ signal, agreement, quality: 0.9, detail: signal });
  const look = (signals: SignalEvidence[], score = 0.6, runnerUp = 0.59): RecognitionResult => ({
    confident: false,
    candidates: [
      { ...candidate("top", score), signals },
      { ...candidate("next", runnerUp), signals: [] },
    ] as RecognitionCandidate[],
  });

  test("is pretty sure, even under the guess bar", () => {
    // Arrange: too close a lead for a plain guess.
    const close = look([cue("image", 0.8)]);

    // Act
    const verdicts = [runVerdict(close), runVerdict(close, { looksAgree: true })];

    // Assert
    expect(verdicts.map((v) => (v.kind === "guess" ? v.tier : v.kind))).toEqual(["unsure", "prettySure"]);
  });

  test("still never against a well-read cue, and never under the no idea bar", () => {
    // Arrange
    const contradicted = look([cue("image", 0.8), cue("collector", -0.6)]);
    const hopeless = look([cue("image", 0.8)], DEFAULT_KNOBS.NO_IDEA_SCORE - 0.01, 0);

    // Act
    const verdicts = [
      runVerdict(contradicted, { looksAgree: true }),
      runVerdict(hopeless, { looksAgree: true }),
    ];

    // Assert
    expect(verdicts.map((v) => v.kind)).toEqual(["unsure", "noIdea"]);
  });
});

describe("looksAgree", () => {
  test.each([
    [["a", "a", "a"], true],
    [["a", "a", "a", "a"], true],
    [["a", "a"], false],
    [["a", "b", "a"], false],
    [[null, null, null], false],
    [[], false],
  ])("%p is %p", (ids, expected) => {
    expect(looksAgree(ids)).toBe(expected);
  });
});

describe("stagedFinish", () => {
  test("goes nonfoil unless the scanner is over 85% sure of another finish", () => {
    // Arrange
    const finishes = ["nonfoil", "foil"];

    // Act
    const picks = [
      stagedFinish(null, finishes),
      stagedFinish({ finish: "foil", confidence: 0.7 }, finishes),
      stagedFinish({ finish: "foil", confidence: 0.85 }, finishes),
      stagedFinish({ finish: "foil", confidence: 0.9 }, finishes),
      stagedFinish({ finish: "etched", confidence: 1 }, ["etched"]),
    ];

    // Assert
    expect(picks).toEqual(["nonfoil", "nonfoil", "nonfoil", "foil", "etched"]);
  });

  test("a printing with no nonfoil goes in its own finish", () => {
    expect(stagedFinish({ finish: "foil", confidence: 0.5 }, ["foil"])).toBe("foil");
    expect(stagedFinish(null, null)).toBe("nonfoil");
  });
});

describe("bestOf", () => {
  test("keeps the look whose top pick scored best", () => {
    const low = { result: result(false, 0.5) };
    const high = { result: result(false, 0.7) };
    expect(bestOf(null, low)).toBe(low);
    expect(bestOf(low, high)).toBe(high);
    expect(bestOf(high, low)).toBe(high);
    expect(bestOf(high, { result: null })).toBe(high);
  });
});

describe("captureMaxSide", () => {
  test("keeps the full size with no card in view", () => {
    expect(captureMaxSide(null, 1920, 1080)).toBe(CAPTURE_MAX_SIDE);
  });

  test("keeps the full size while the card is small in the frame", () => {
    // Card 600 px tall in a 1280 px tall portrait frame: it needs every pixel.
    expect(captureMaxSide(rect(150, 300, 430, 600), 720, 1280)).toBe(CAPTURE_MAX_SIDE);
    // Card 1000 px tall in a 1920 px tall frame: 1920 * 1700 / 1000 is over the cap.
    expect(captureMaxSide(rect(200, 400, 714, 1000), 1080, 1920)).toBe(CAPTURE_MAX_SIDE);
  });

  test("shrinks the frame when the card fills most of it", () => {
    // Card 1800 px tall in a 1920 px tall frame: 1920 * 1700 / 1800 (680 x 2 for the text, x 1.25).
    expect(captureMaxSide(rect(0, 60, 1286, 1800), 1080, 1920)).toBe(1814);
  });

  test("never drops below what the corner model reads", () => {
    // Corners past the frame's edges (the card is closer than the frame).
    expect(captureMaxSide(rect(-1400, -2000, 3600, 5200), 720, 1280)).toBe(CAPTURE_MIN_SIDE);
  });

  test("uses the card's long side whichever way it's turned", () => {
    expect(captureMaxSide(rect(60, 0, 1800, 1286), 1920, 1080)).toBe(1814);
  });
});
