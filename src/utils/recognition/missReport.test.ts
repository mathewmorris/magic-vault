import { missSummary } from "./missReport";
import type { CardOcrResult } from "./ocr";
import type { RecognitionResult } from "./fuse";

describe("missSummary", () => {
  test("says how long each step took, what it read and the best candidates", () => {
    // Arrange
    const ocr = {
      name: "Llanowar Elvs",
      collector: { setCode: "m19", collectorNumber: "314", lang: null, rarity: null, total: null },
      rawTitle: "Llanowar  Elvs\n",
      rawCollector: "314/280 C M19",
    } as unknown as CardOcrResult;
    const result = {
      confident: false,
      candidates: [
        { card: { name: "Llanowar Elves", set: "m19", collector_number: "314" }, score: 0.61, similarity: 0.72 },
        { card: { name: "Llanowar Elves", set: "dom", collector_number: "168" }, score: 0.55, similarity: null },
      ],
    } as unknown as RecognitionResult;

    // Act
    const line = missSummary({
      outcome: "unsure",
      mode: "snap",
      textOnly: true,
      foundCard: true,
      timings: { find: { ms: 120.4, calls: 1 }, pictures: { ms: 8000, calls: 10 } },
      ocr,
      result,
    });

    // Assert
    expect(line).toBe(
      'unsure; snap; text only; card found; took 8120ms (find 120ms, pictures 8000ms x10); ' +
        'read name "Llanowar Elvs" (raw "Llanowar Elvs"), set "m19", number "314" (raw "314/280 C M19"); ' +
        "best: Llanowar Elves m19 #314 score 0.61 art 0.72 | Llanowar Elves dom #168 score 0.55",
    );
  });

  test("a miss with no card found and nothing read", () => {
    const line = missSummary({
      outcome: "missed",
      mode: "auto",
      textOnly: false,
      foundCard: false,
      attempts: 3,
      timings: {},
      ocr: null,
      result: null,
    });
    expect(line).toBe("missed; auto; with pictures; 3 looks; no card found; took 0ms (no steps); text reader read nothing; no candidates");
  });
});
