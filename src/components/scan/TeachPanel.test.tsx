/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";

import { readScanLog, SCAN_LOG_KEY, type CardFacts, type LoggedCandidate, type ScanLogEntry } from "~/utils/recognition/scanLog";
import TeachPanel from "./TeachPanel";

const M12: CardFacts = { set: "m12", number: "140", year: 2011, rarity: "common", border: "black", frame: "2003" };
const A25: CardFacts = { set: "a25", number: "120", year: 2018, rarity: "common", border: "black", frame: "2015" };

const cand = (id: string, facts: CardFacts): LoggedCandidate => ({
  id,
  name: "Goblin Grenade",
  printing: `${facts.set} ${facts.number}`,
  score: 1,
  similarity: null,
  cues: {},
  facts,
});

function entry(at: string, number: string): ScanLogEntry {
  return {
    at,
    how: "auto",
    chosen: "m12",
    confident: true,
    candidates: [cand("m12", M12), cand("a25", A25)],
    reads: { name: "Goblin Grenade", number, year: 2011 },
  };
}

function setup(entries: ScanLogEntry[]) {
  window.localStorage.setItem(SCAN_LOG_KEY, JSON.stringify(entries));
  render(<TeachPanel />);
}

beforeEach(() => window.localStorage.clear());

describe("TeachPanel", () => {
  test("with nothing logged, says there's nothing to grade", () => {
    // Arrange / Act
    setup([]);
    // Assert
    expect(screen.getByTestId("part-report").textContent).toContain("Nothing to grade yet");
  });

  test("the report card counts each part and names the one to teach next", () => {
    // Arrange / Act
    setup([entry("1", "140"), entry("2", "999"), entry("3", "998"), entry("4", "140")]);
    // Assert
    expect(screen.getByTestId("part-score-number").textContent).toContain("2 of 4 right");
    expect(screen.getByTestId("part-score-name").textContent).toContain("4 of 4 right");
    expect(screen.getByTestId("teach-next").textContent).toContain("Teach this next: collector number");
  });

  test("with too few scans to pick one, it doesn't claim every part was right", () => {
    // Arrange / Act
    setup([entry("1", "999")]);
    // Assert
    expect(screen.getByTestId("part-score-number").textContent).toContain("0 of 1 right");
    expect(screen.getByTestId("teach-next").textContent).toContain("A few parts read wrong");
  });

  test("with nothing wrong, says every part was right", () => {
    // Arrange / Act
    setup([entry("1", "140")]);
    // Assert
    expect(screen.getByTestId("teach-next").textContent).toContain("Every part that was read got it right");
  });

  test("grades only the last N scans", () => {
    // Arrange
    setup([entry("1", "999"), entry("2", "999"), entry("3", "140")]);
    // Act
    fireEvent.change(screen.getByLabelText("Scans to grade"), { target: { value: "1" } });
    // Assert
    expect(screen.getByTestId("part-score-number").textContent).toContain("1 of 1 right");
  });

  test("opens a recent scan and shows each part next to what it should be, wrong ones marked", () => {
    // Arrange
    setup([entry("1", "140"), entry("2", "999")]);
    const recent = within(screen.getByTestId("recent-scans")).getAllByRole("button");
    // Newest first.
    expect(recent[0]!.textContent).toContain("collector number wrong");
    expect(recent[1]!.textContent).toContain("all good");
    // Act
    fireEvent.click(recent[0]!);
    // Assert
    const number = screen.getByTestId("teach-part-number");
    expect(number.getAttribute("data-verdict")).toBe("wrong");
    expect(number.textContent).toContain("999");
    expect(number.textContent).toContain("140");
    expect(screen.getByTestId("teach-part-name").getAttribute("data-verdict")).toBe("right");
    expect(screen.getByTestId("teach-part-set").getAttribute("data-verdict")).toBe("unread");
  });

  test("fixing the kept card re-labels the scan in the log", () => {
    // Arrange: the scan kept M12, read 120, but it was really the A25 one.
    setup([entry("1", "120")]);
    fireEvent.click(within(screen.getByTestId("recent-scans")).getByRole("button"));
    expect(screen.getByTestId("teach-part-number").getAttribute("data-verdict")).toBe("wrong");
    // Act
    fireEvent.click(screen.getByRole("button", { name: "Goblin Grenade (A25 120)" }));
    // Assert
    expect(readScanLog()[0]).toMatchObject({ chosen: "a25", relabelledFrom: "m12" });
    expect(screen.getByTestId("teach-part-number").getAttribute("data-verdict")).toBe("right");
    expect(screen.getByTestId("teach-part-year").getAttribute("data-verdict")).toBe("wrong");
  });

  test("none of these takes the scan out of the report", () => {
    // Arrange
    setup([entry("1", "999")]);
    fireEvent.click(within(screen.getByTestId("recent-scans")).getByRole("button"));
    // Act
    fireEvent.click(screen.getByRole("button", { name: "Not any of these" }));
    // Assert
    expect(readScanLog()[0]!.notListed).toBe(true);
    expect(screen.getByTestId("part-report").textContent).toContain("Nothing to grade yet");
  });
});
