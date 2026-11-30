/** @jest-environment jsdom */
import type { ScanCard } from "~/server/api/routers/scan";
import type { RecognitionCandidate, SignalEvidence } from "./fuse";
import {
  clearScanLog,
  logScan,
  markLastUndone,
  MAX_LOG_ENTRIES,
  readScanLog,
  SCAN_LOG_KEY,
  scanLogCounts,
  toLoggedCandidate,
} from "./scanLog";

function candidate(id: string, signals: SignalEvidence[], similarity: number | null = 0.6): RecognitionCandidate {
  return {
    card: { id, name: "Goblin Grenade", set: "m12", collector_number: "140" } as ScanCard,
    face: 0,
    similarity,
    nameScore: 1,
    score: 0.71234,
    reasons: [],
    signals,
    suggestedFinish: { finish: "nonfoil", confidence: 1, reason: "" },
  };
}

const ev = (signal: SignalEvidence["signal"], agreement: number, quality: number): SignalEvidence => ({
  signal,
  agreement,
  quality,
  detail: "",
});

beforeEach(() => clearScanLog());

describe("toLoggedCandidate", () => {
  test("keeps agreement times quality per cue, and null for cues not read", () => {
    const logged = toLoggedCandidate(candidate("a", [ev("name", 1, 0.9), ev("year", -0.5, 0.5)]));
    expect(logged).toMatchObject({ id: "a", printing: "m12 140", score: 0.712, similarity: 0.6 });
    expect(logged.cues).toMatchObject({ name: 0.9, year: -0.25, image: null, collector: null });
  });

  test("a cue read twice keeps the stronger reading", () => {
    const logged = toLoggedCandidate(candidate("a", [ev("rarity", 0.3, 1), ev("rarity", -0.8, 1)]));
    expect(logged.cues.rarity).toBe(-0.8);
  });
});

describe("the log", () => {
  test("keeps each kept card, and Undo marks the last one", () => {
    logScan({ how: "auto", chosen: "a", confident: true, candidates: [candidate("a", []), candidate("b", [])] });
    logScan({ how: "picked", chosen: "b", confident: false, candidates: [candidate("a", []), candidate("b", [])] });
    expect(scanLogCounts(readScanLog())).toEqual({ kept: 2, picked: 1, corrected: 1 });
    markLastUndone();
    expect(readScanLog()[1]!.undone).toBe(true);
    expect(scanLogCounts(readScanLog())).toEqual({ kept: 1, picked: 0, corrected: 0 });
  });

  test("a scan with no candidates isn't logged", () => {
    logScan({ how: "picked", chosen: "a", confident: false, candidates: [] });
    expect(readScanLog()).toEqual([]);
  });

  test("drops the oldest past the cap", () => {
    const entries = Array.from({ length: MAX_LOG_ENTRIES }, (_, i) => ({ at: "", how: "auto", chosen: `${i}` }));
    window.localStorage.setItem(SCAN_LOG_KEY, JSON.stringify(entries));
    logScan({ how: "auto", chosen: "new", confident: true, candidates: [candidate("new", [])] });
    const log = readScanLog();
    expect(log).toHaveLength(MAX_LOG_ENTRIES);
    expect(log[0]!.chosen).toBe("1");
    expect(log[log.length - 1]!.chosen).toBe("new");
  });

  test("a broken log reads as empty", () => {
    window.localStorage.setItem(SCAN_LOG_KEY, "{not json");
    expect(readScanLog()).toEqual([]);
  });
});
