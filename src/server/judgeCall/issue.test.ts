import { browserSummary, issueBody, issueTitle, pagePath } from "./issue";

const report = {
  id: "jc_1",
  whatHappened: "Scan button did nothing\nTried twice",
  expected: "It should open the camera",
  pageUrl: "https://magicvault.app/scan?x=1",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  viewport: "1280x720 @1x",
  createdAt: new Date("2026-11-28T12:00:00Z"),
};

describe("issueTitle", () => {
  test("uses the first line of what happened", () => {
    expect(issueTitle(report.whatHappened)).toBe("Judge Call: Scan button did nothing");
  });

  test("clips long reports", () => {
    const title = issueTitle("a".repeat(300));
    expect(title.length).toBeLessThanOrEqual("Judge Call: ".length + 72);
    expect(title.endsWith("…")).toBe(true);
  });

  test("never comes out empty", () => {
    expect(issueTitle("   ")).toBe("Judge Call: Problem report");
  });
});

describe("browserSummary", () => {
  test("reads common browsers", () => {
    expect(browserSummary(report.userAgent)).toBe("Chrome 131 on Windows");
    expect(
      browserSummary(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari 17 on iOS");
    expect(browserSummary(null)).toBe("Unknown");
  });
});

describe("issueBody", () => {
  test("has the same sections every time", () => {
    const body = issueBody(report, { id: "user_1", name: "Reid Smith" }, "https://x/shot.jpg");
    for (const heading of ["## What happened", "## What they expected", "## Where", "## Device", "## Screenshot", "## Reporter"]) {
      expect(body).toContain(heading);
    }
    expect(body).toContain("> Scan button did nothing\n> Tried twice");
    expect(body).toContain("`/scan?x=1`");
    expect(body).toContain("- **Full link:** `https://magicvault.app/scan?x=1`");
    expect(body.startsWith("_Everything quoted below was typed by a site user.")).toBe(true);
    expect(body).toContain("![Screenshot of the page](https://x/shot.jpg)");
    expect(body).toContain("<!-- judge-call:jc_1 -->");
  });

  test("names the reporter by first name only, no email", () => {
    const body = issueBody(report, { id: "user_1", name: "Reid Smith" });
    expect(body).toContain("Reid (user `user_1`)");
    expect(body).not.toContain("Smith");
    expect(body).toContain("None sent.");
  });

  test("can't ping people from inside a report", () => {
    const body = issueBody({ ...report, whatHappened: "hey @mathewmorris look" }, { id: "u", name: null });
    expect(body).not.toMatch(/@mathewmorris/);
  });
});

test("pagePath drops the host", () => {
  expect(pagePath("https://a.b/c/d?e=1")).toBe("/c/d?e=1");
  expect(pagePath("not a url")).toBe("not a url");
});
