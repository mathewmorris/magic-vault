import type { MatchOption } from "~/components/scan/ScanMatches";
import {
  averageSnapMs,
  formatSnapSummary,
  lastAdded,
  lastAddedAs,
  MAX_RETRY_FRAMES,
  nextQueued,
  previousCardId,
  snapMetrics,
  snapReducer,
  snapSummary,
  waitingCount,
  type SnapItem,
} from "./snapQueue";

const frame = { data: new Uint8ClampedArray(4), width: 1, height: 1 };

function item(id: number, overrides: Partial<SnapItem> = {}): SnapItem {
  return { id, at: 1000 + id, frames: [frame, frame], thumb: null, status: "queued", attempts: 0, reason: "left", ...overrides };
}

const bolt: MatchOption = { id: "bolt", name: "Lightning Bolt", score: 0.9, imageUrl: null };
const shock: MatchOption = { id: "shock", name: "Shock", score: 0.5, imageUrl: null };

describe("snapReducer", () => {
  test("keeps snaps in the order they were taken and identifies the oldest first", () => {
    // Arrange
    let items = snapReducer([], { type: "snap", item: item(1) });
    items = snapReducer(items, { type: "snap", item: item(2) });

    // Act
    const first = nextQueued(items);
    items = snapReducer(items, { type: "start", id: 1 });

    // Assert
    expect(first?.id).toBe(1);
    expect(nextQueued(items)?.id).toBe(2);
    expect(items[0]).toMatchObject({ status: "identifying", attempts: 1 });
    expect(waitingCount(items)).toBe(2);
  });

  test("drops the frames once a snap is done, whatever the result", () => {
    // Arrange
    const items = [item(1), item(2), item(3)];

    // Act
    let next = snapReducer(items, { type: "added", id: 1, option: bolt, seq: 1 });
    next = snapReducer(next, { type: "unsure", id: 2, candidates: [bolt, shock], ocrName: "Lightning Bolt" });
    next = snapReducer(next, { type: "missed", id: 3 });

    // Assert
    expect(next.map((entry) => entry.frames)).toEqual([null, null, null]);
    expect(next.map((entry) => entry.status)).toEqual(["added", "unsure", "missed"]);
    expect(next[1]).toMatchObject({ candidates: [bolt, shock], ocrName: "Lightning Bolt" });
    expect(waitingCount(next)).toBe(0);
  });

  test("undone puts the added card back at the top of the picks", () => {
    // Arrange
    const items = [item(1, { status: "added", option: shock, candidates: [bolt, shock], addSeq: 1, frames: null })];

    // Act
    const next = snapReducer(items, { type: "undone", id: 1 });

    // Assert
    expect(next[0]).toMatchObject({ status: "unsure", option: undefined, addSeq: undefined });
    expect(next[0]!.candidates).toEqual([shock, bolt]);
    expect(next[0]!.note).toMatch(/Took it back out/);
  });

  test("clearing keeps only what's still waiting", () => {
    // Arrange
    const items = [item(1, { status: "added", option: bolt }), item(2, { status: "identifying" }), item(3)];

    // Act
    const next = snapReducer(items, { type: "clearDone" });

    // Assert
    expect(next.map((entry) => entry.id)).toEqual([2, 3]);
  });
});

describe("lookups", () => {
  test("lastAdded goes by the order of adds, not of snaps", () => {
    // Arrange: snap 2 was added first, snap 1 picked by hand later.
    const items = [
      item(1, { status: "added", option: bolt, addSeq: 2 }),
      item(2, { status: "added", option: shock, addSeq: 1 }),
      item(3, { status: "unsure" }),
    ];

    // Act / Assert
    expect(lastAdded(items)?.id).toBe(1);
    expect(lastAddedAs(items, "shock")?.id).toBe(2);
    expect(lastAddedAs(items, "nope")).toBeNull();
    expect(lastAdded([item(4)])).toBeNull();
  });

  test("previousCardId is the card the snap before was added as", () => {
    // Arrange
    const items = [item(1, { status: "added", option: bolt }), item(2), item(3, { status: "missed" }), item(4)];

    // Act / Assert
    expect(previousCardId(items, 2)).toBe("bolt");
    expect(previousCardId(items, 1)).toBeNull();
    expect(previousCardId(items, 4)).toBeNull();
  });
});

describe("snapSummary", () => {
  test("counts each kind, and says what's still going only when something is", () => {
    // Arrange
    const items = [
      item(1, { status: "added" }),
      item(2, { status: "added" }),
      item(3, { status: "unsure" }),
      item(4, { status: "missed" }),
      item(5, { status: "identifying" }),
    ];

    // Act
    const summary = snapSummary(items);

    // Assert
    expect(summary).toEqual({ snapped: 5, added: 2, toCheck: 1, missed: 1, working: 1, later: 0 });
    expect(formatSnapSummary(summary)).toBe("5 snapped, 2 added, 1 to check, 1 missed, 1 still going");
    expect(formatSnapSummary(snapSummary(items.slice(0, 4)))).toBe("4 snapped, 2 added, 1 to check, 1 missed");
  });
});

describe("timing", () => {
  test("keeps when the first try started and how long it took", () => {
    // Arrange
    let items = [item(1)];

    // Act
    items = snapReducer(items, { type: "start", id: 1, at: 5000 });
    items = snapReducer(items, { type: "start", id: 1 });
    items = snapReducer(items, { type: "added", id: 1, option: bolt, seq: 1 });
    items = snapReducer(items, { type: "timed", id: 1, ms: 6200 });

    // Assert
    expect(items[0]).toMatchObject({ status: "added", startedAt: 5000, ms: 6200, attempts: 2 });
  });

  test("averages the snaps that are done, and is null before any is", () => {
    // Arrange
    const none = [item(1), item(2, { status: "identifying" })];
    const some = [item(1, { status: "added", ms: 4000 }), item(2, { status: "missed", ms: 8000 }), item(3)];

    // Act
    const before = averageSnapMs(none);
    const after = averageSnapMs(some);

    // Assert
    expect(before).toBeNull();
    expect(after).toBe(6000);
  });
});

describe("rescan, try again and metrics", () => {
  const step = { step: "Decision", detail: "Couldn't make it out.", tone: "bad" as const };

  test("keeps the trace and a frame to try again from, then queues it again from that frame", () => {
    // Arrange
    let items = [item(1, { status: "missed", frames: null })];
    items = snapReducer(items, { type: "inspected", id: 1, trace: [step], timings: { read: { ms: 900 } }, turned: true, retryFrame: frame });

    // Act
    const retried = snapReducer(snapReducer(items, { type: "later", id: 1, later: true }), { type: "retry", id: 1 });

    // Assert
    expect(items[0]).toMatchObject({ trace: [step], turned: true, retryFrame: frame });
    expect(retried[0]).toMatchObject({ status: "queued", frames: [frame], retryFrame: null, later: false });
    expect(nextQueued(retried)?.id).toBe(1);
  });

  test("only tries again what kept a frame, and never an added card", () => {
    // Arrange
    const items = [item(1, { status: "missed", frames: null }), item(2, { status: "added", option: bolt, retryFrame: frame })];

    // Act
    const after = snapReducer(snapReducer(items, { type: "retry", id: 1 }), { type: "retry", id: 2 });

    // Assert
    expect(after.map((i) => i.status)).toEqual(["missed", "added"]);
  });

  test("keeps frames on only the newest few", () => {
    // Arrange
    let items: SnapItem[] = Array.from({ length: MAX_RETRY_FRAMES + 2 }, (_, i) => item(i + 1, { status: "missed", frames: null }));

    // Act
    for (const it of [...items]) {
      items = snapReducer(items, { type: "inspected", id: it.id, trace: [], timings: {}, retryFrame: frame });
    }

    // Assert
    expect(items.filter((i) => i.retryFrame).map((i) => i.id)).toEqual(
      Array.from({ length: MAX_RETRY_FRAMES }, (_, i) => i + 3),
    );
  });

  test("counts the ones marked to rescan in the summary", () => {
    // Arrange
    const items = [item(1, { status: "missed", later: true }), item(2, { status: "added", option: bolt })];

    // Act
    const line = formatSnapSummary(snapSummary(items));

    // Assert
    expect(line).toBe("2 snapped, 1 added, 0 to check, 1 missed, 1 to rescan");
  });

  test("works out the auto-add rate, pace, deck time and average step times", () => {
    // Arrange
    const items = [
      item(1, { at: 0, status: "added", option: bolt, ms: 3000, timings: { read: { ms: 1000 }, find: { ms: 10 } } }),
      item(2, { at: 30_000, status: "added", option: bolt, ms: 3000, timings: { read: { ms: 2000 } }, turned: true }),
      item(3, { at: 57_000, status: "missed", ms: 3000 }),
    ];

    // Act
    const metrics = snapMetrics(items, 120_000);

    // Assert
    expect(metrics.autoRate).toBeCloseTo(2 / 3);
    expect(metrics.perMinute).toBeCloseTo(2);
    expect(metrics.deckMinutes).toBeCloseTo(50);
    expect(metrics.steps.read).toBeCloseTo(1500);
    expect(metrics.turned).toBe(1);
  });
});
