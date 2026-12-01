/** @jest-environment jsdom */
import type { ScanCard } from "~/server/api/routers/scan";
import type { RecognitionCandidate, SignalEvidence } from "./fuse";
import type { CardOcrResult } from "./ocr";
import type { SetSymbolOutcome } from "./orientation";
import {
  cardFacts,
  clearScanLog,
  logScan,
  markLastUndone,
  markUndone,
  MAX_LOG_ENTRIES,
  partReads,
  readScanLog,
  relabelScan,
  SCAN_LOG_KEY,
  scanForLog,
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

/** A second entry, a moment later than the first. */
function writeLater() {
  const entries = readScanLog();
  window.localStorage.setItem(
    SCAN_LOG_KEY,
    JSON.stringify([...entries, { ...entries[0]!, at: "2999-01-01T00:00:00.000Z", chosen: "b" }]),
  );
}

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
    expect(logScan({ how: "picked", chosen: "a", confident: false, candidates: [] })).toBeNull();
    expect(readScanLog()).toEqual([]);
  });

  test("markUndone marks the entry it's given, not just the last", () => {
    // Arrange
    const at = logScan({ how: "auto", chosen: "a", confident: false, candidates: [candidate("a", []), candidate("b", [])] });
    writeLater();
    // Act
    markUndone(at!);
    // Assert
    expect(readScanLog()[0]!.undone).toBe(true);
    expect(readScanLog()[1]!.undone).toBeUndefined();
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

describe("what each part read", () => {
  const ocr: CardOcrResult = {
    name: "Goblin Grenade",
    collector: { collectorNumber: null, setCode: "m12", lang: "en", rarity: "C", total: null, foilMark: "nonfoil" },
    bottom: { year: 2011, collectorNumber: "140", total: "249" },
    rawTitle: "",
    rawCollector: "",
  };
  const setSymbol = {
    scores: { m12: 0.81, a25: 0.4, me4: 0.95 },
    quality: 1,
    mask: new Uint8Array(32 * 32),
  } as SetSymbolOutcome;

  test("takes each part's read from the OCR, the symbol and the colour reads", () => {
    // Arrange
    const result = {
      candidates: [],
      confident: false,
      colours: { rarityColour: { value: "common" as const, quality: 0.8 }, border: null },
    };
    // Act
    const reads = partReads({ ocr, setSymbol, result });
    // Assert: the number comes off the bottom line; a digital-only set's symbol never wins.
    expect(reads).toEqual({
      name: "Goblin Grenade",
      set: "m12",
      number: "140",
      year: 2011,
      foil: "nonfoil",
      symbol: { set: "m12", score: 0.81 },
      rarityLetter: "C",
      rarityColour: "common",
      border: null,
    });
  });

  test("nothing read reads as nulls", () => {
    expect(partReads({})).toEqual({
      name: null,
      set: null,
      number: null,
      year: null,
      foil: null,
      symbol: null,
      rarityLetter: null,
      rarityColour: null,
      border: null,
    });
  });

  test("logs the reads and each candidate's facts with the kept card", () => {
    // Arrange
    const result = { candidates: [candidate("a", []), candidate("b", [])], confident: true };
    // Act
    logScan({ how: "auto", chosen: "a", confident: true, ...scanForLog({ ocr, setSymbol, result }, () => "ff") });
    // Assert
    const [logged] = readScanLog();
    expect(logged!.reads?.number).toBe("140");
    expect(logged!.symbol).toBe("ff");
    expect(logged!.candidates[0]!.facts).toMatchObject({ set: "m12", number: "140" });
  });
});

describe("cardFacts", () => {
  test("keeps the release year, finishes and each face's name", () => {
    // Arrange
    const card = {
      id: "x",
      name: "Delver of Secrets // Insectile Aberration",
      set: "isd",
      collector_number: "51",
      rarity: "common",
      released_at: "2011-09-30",
      finishes: ["nonfoil", "foil"],
      border_color: "black",
      frame: "2003",
      card_faces: [{ name: "Delver of Secrets" }, { name: "Insectile Aberration" }],
    } as unknown as ScanCard;
    // Act
    const facts = cardFacts(card);
    // Assert
    expect(facts).toEqual({
      set: "isd",
      number: "51",
      year: 2011,
      released: "2011-09-30",
      rarity: "common",
      finishes: ["nonfoil", "foil"],
      border: "black",
      frame: "2003",
      faces: ["Delver of Secrets", "Insectile Aberration"],
    });
  });
});

describe("relabelScan", () => {
  test("changes the kept card to another candidate, and remembers the first", () => {
    // Arrange
    logScan({ how: "auto", chosen: "a", confident: true, candidates: [candidate("a", []), candidate("b", [])] });
    const { at } = readScanLog()[0]!;
    // Act
    relabelScan(at, "b");
    // Assert
    expect(readScanLog()[0]).toMatchObject({ chosen: "b", relabelledFrom: "a" });
    expect(scanLogCounts(readScanLog()).corrected).toBe(1);
    relabelScan(at, "a");
    expect(readScanLog()[0]).toMatchObject({ chosen: "a", relabelledFrom: "a" });
  });

  test("a card not among the candidates is ignored; none of these takes it out of the counts", () => {
    // Arrange
    logScan({ how: "auto", chosen: "a", confident: true, candidates: [candidate("a", []), candidate("b", [])] });
    const { at } = readScanLog()[0]!;
    // Act / Assert
    relabelScan(at, "zzz");
    expect(readScanLog()[0]!.chosen).toBe("a");
    relabelScan(at, null);
    expect(readScanLog()[0]!.notListed).toBe(true);
    expect(scanLogCounts(readScanLog()).kept).toBe(0);
    relabelScan(at, "b");
    expect(readScanLog()[0]!.notListed).toBeUndefined();
  });

  test("an old entry with no reads still reads back fine", () => {
    window.localStorage.setItem(
      SCAN_LOG_KEY,
      JSON.stringify([{ at: "t", how: "auto", chosen: "a", confident: true, candidates: [] }]),
    );
    expect(readScanLog()[0]!.reads).toBeUndefined();
    expect(scanLogCounts(readScanLog()).kept).toBe(1);
  });
});

describe("a full browser", () => {
  test("drops the oldest half when storage is full, so the new scan still gets in", () => {
    // Arrange: storage takes at most 2 entries.
    for (let i = 0; i < 4; i++) {
      logScan({ how: "auto", chosen: `${i}`, confident: true, candidates: [candidate(`${i}`, [])] });
    }
    const original = Storage.prototype.setItem;
    const setItem = jest.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if ((JSON.parse(value) as unknown[]).length > 2) throw new Error("QuotaExceededError");
      original.call(this, key, value);
    });
    // Act
    try {
      logScan({ how: "auto", chosen: "new", confident: true, candidates: [candidate("new", [])] });
    } finally {
      setItem.mockRestore();
    }
    // Assert
    expect(readScanLog().map((e) => e.chosen)).toEqual(["3", "new"]);
  });
});
