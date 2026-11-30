import { buildSnapTrace, type TraceInput } from "./snapTrace";

const base: TraceInput = {
  detection: null,
  frames: 3,
  textSharpness: 40,
  upright: null,
  orientation: null,
  orientationsTried: [],
  ocr: null,
  server: null,
  result: null,
  setSymbol: null,
  timings: {},
  outcome: "missed",
  sureAt: 0.7,
};

describe("buildSnapTrace", () => {
  test("stops at the first step when no card was found, and says so in the decision", () => {
    // Arrange
    const input = { ...base, timings: { find: { ms: 8 } } };

    // Act
    const steps = buildSnapTrace(input);

    // Assert
    expect(steps.map((s) => s.step)).toEqual(["Found the card", "Decision"]);
    expect(steps[0]).toMatchObject({ tone: "bad", ms: 8 });
    expect(steps[1]!.detail).toBe("Couldn't make it out: no card was found.");
  });

  test("walks every step for a card that was turned round and added", () => {
    // Arrange
    const input = {
      ...base,
      detection: { source: "edges", score: 0.92, fit: 0.97, detail: 21 } as unknown as TraceInput["detection"],
      upright: { turn: 180 as const, lower: 0.2, upper: 0.85 },
      orientation: 0 as const,
      orientationsTried: [0 as const],
      ocr: { name: "Wood Elves", collector: { setCode: "dmr", collectorNumber: "187" } } as unknown as TraceInput["ocr"],
      server: { printing: { name: "Wood Elves" }, named: [], matches: [] } as unknown as TraceInput["server"],
      result: {
        confident: true,
        candidates: [{ card: { name: "Wood Elves", set: "dmr", collector_number: "187" }, score: 0.93, reasons: ["set + number"] }],
      } as unknown as TraceInput["result"],
      outcome: "added" as const,
      timings: { read: { ms: 950 } },
    };

    // Act
    const steps = buildSnapTrace(input);

    // Assert
    expect(steps.map((s) => s.step)).toEqual([
      "Found the card",
      "Which way up",
      "Read the text",
      "Looked it up",
      "Ranked guesses",
      "Decision",
    ]);
    expect(steps[1]!.detail).toContain("Looked upside down");
    expect(steps[2]).toMatchObject({ tone: "ok", ms: 950 });
    expect(steps[2]!.detail).toBe('name "Wood Elves", set DMR #187.');
    expect(steps[4]!.detail).toBe("Wood Elves (DMR #187) 0.93: set + number");
    expect(steps[5]).toMatchObject({ tone: "ok", detail: "Added Wood Elves: score 0.93, needs 0.70." });
  });

  test("says why it wasn't sure", () => {
    // Arrange
    const input = {
      ...base,
      detection: { source: "edges", score: 0.8 } as unknown as TraceInput["detection"],
      ocr: { name: "Shock" } as unknown as TraceInput["ocr"],
      server: { named: [], matches: [] } as unknown as TraceInput["server"],
      result: { confident: false, candidates: [{ card: { name: "Shock" }, score: 0.5, reasons: [] }] } as unknown as TraceInput["result"],
      outcome: "unsure" as const,
      soft: true,
    };

    // Act
    const decision = buildSnapTrace(input).at(-1)!;

    // Assert
    expect(decision.tone).toBe("warn");
    expect(decision.detail).toBe(
      "Not sure, so you pick: the picture was soft, so it waits for a tap; the top guesses are too close together or the cues disagree; top score 0.50 is under 0.70.",
    );
  });
});
