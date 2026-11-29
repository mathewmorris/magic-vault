import type { MatchOption } from "~/components/scan/ScanMatches";
import {
  averageSnapMs,
  formatSnapSummary,
  lastAdded,
  lastAddedAs,
  nextQueued,
  previousCardId,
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
    expect(summary).toEqual({ snapped: 5, added: 2, toCheck: 1, missed: 1, working: 1 });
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
