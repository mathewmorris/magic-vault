import prismaMock from "singleton";
import { TRPCError } from "@trpc/server";

import { createInnerTRPCContext } from "../trpc";
import { appRouter } from "../root";

const userId = "user123";
const createdAt = new Date("2026-11-28T12:00:00Z");

const authedCaller = () => {
  const ctx = createInnerTRPCContext({ session: { user: { id: userId, name: "Reid Smith" }, expires: "1" } });
  return appRouter.createCaller({ ...ctx, prisma: prismaMock });
};
const unauthedCaller = () => {
  const ctx = createInnerTRPCContext({ session: null });
  return appRouter.createCaller({ ...ctx, prisma: prismaMock });
};

const input = {
  whatHappened: "Scan button did nothing",
  expected: "Camera opens",
  pageUrl: "https://magicvault.app/scan",
  userAgent: "Mozilla/5.0 Chrome/131.0",
  viewport: "1280x720 @1x",
};

function savedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "jc_1",
    userId,
    createdAt,
    whatHappened: input.whatHappened,
    expected: input.expected,
    pageUrl: input.pageUrl,
    userAgent: input.userAgent,
    viewport: input.viewport,
    screenshot: null,
    screenshotKey: null,
    issueNumber: null,
    issueUrl: null,
    status: "open",
    statusCheckedAt: null,
    fixedAt: null,
    fixedSeenAt: null,
    ...overrides,
  };
}

const realFetch = global.fetch;
const env = { ...process.env };

afterEach(() => {
  global.fetch = realFetch;
  process.env = { ...env };
});

beforeEach(() => {
  delete process.env.VERCEL_ENV;
  delete process.env.JUDGE_CALL_GITHUB_ON_PREVIEW;
});

describe("judgeCall.send", () => {
  test("signed-out visitors can't call a judge", async () => {
    await expect(unauthedCaller().judgeCall.send(input)).rejects.toBeInstanceOf(TRPCError);
  });

  test("saves to the database only when no GitHub token is set", async () => {
    delete process.env.JUDGE_CALL_GITHUB_TOKEN;
    prismaMock.judgeCall.count.mockResolvedValue(0);
    prismaMock.judgeCall.create.mockResolvedValue(savedRow());
    global.fetch = jest.fn();

    const result = await authedCaller().judgeCall.send(input);

    expect(result).toEqual({ id: "jc_1", filed: false, issueNumber: null, issueUrl: null });
    expect(prismaMock.judgeCall.create.mock.calls[0]?.[0].data).toMatchObject({
      userId,
      whatHappened: input.whatHappened,
      screenshotKey: null,
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("files a labeled GitHub issue when a token is set", async () => {
    process.env.JUDGE_CALL_GITHUB_TOKEN = "secret";
    prismaMock.judgeCall.count.mockResolvedValue(0);
    prismaMock.judgeCall.create.mockResolvedValue(
      savedRow({ screenshot: "data:image/jpeg;base64,AAAA", screenshotKey: "k" }),
    );
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ number: 42, html_url: "https://github.com/mathewmorris/magic-vault/issues/42" }),
    });
    global.fetch = fetchMock;

    const result = await authedCaller().judgeCall.send({ ...input, screenshot: "data:image/jpeg;base64,AAAA" });

    expect(result).toEqual(expect.objectContaining({ filed: true, issueNumber: 42 }));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/mathewmorris/magic-vault/issues");
    const sent = JSON.parse(init.body as string) as { title: string; body: string; labels: string[] };
    expect(sent.title).toBe("Judge Call: Scan button did nothing");
    expect(sent.labels).toContain("report");
    expect(sent.body).toContain("/api/judge-call/screenshot/jc_1?key=k");
    expect(sent.body).toContain("Reid (user `user123`)");
    expect(prismaMock.judgeCall.update.mock.calls[0]?.[0].data).toMatchObject({ issueNumber: 42 });
  });

  test("previews keep reports in the app even with a token, unless filing is turned on there", async () => {
    process.env.JUDGE_CALL_GITHUB_TOKEN = "secret";
    process.env.VERCEL_ENV = "preview";
    prismaMock.judgeCall.count.mockResolvedValue(0);
    prismaMock.judgeCall.create.mockResolvedValue(savedRow());
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ number: 7, html_url: "https://github.com/mathewmorris/magic-vault/issues/7" }),
    });
    global.fetch = fetchMock;

    expect((await authedCaller().judgeCall.send(input)).filed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    process.env.JUDGE_CALL_GITHUB_ON_PREVIEW = "on";
    expect((await authedCaller().judgeCall.send(input)).filed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("keeps the report when GitHub fails", async () => {
    process.env.JUDGE_CALL_GITHUB_TOKEN = "secret";
    prismaMock.judgeCall.count.mockResolvedValue(0);
    prismaMock.judgeCall.create.mockResolvedValue(savedRow());
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({}) });
    jest.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await authedCaller().judgeCall.send(input);

    expect(result.filed).toBe(false);
    expect(prismaMock.judgeCall.update).not.toHaveBeenCalled();
  });

  test("refuses once the whole site has saved a day's worth of reports", async () => {
    // Per-user counts are fine; the site-wide count is full.
    prismaMock.judgeCall.count.mockImplementation(((args: { where: { userId?: string } }) =>
      Promise.resolve(args.where.userId ? 0 : 100)) as never);

    await expect(authedCaller().judgeCall.send(input)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(prismaMock.judgeCall.create).not.toHaveBeenCalled();
  });

  test("saves but doesn't file once today's issue cap is reached", async () => {
    process.env.JUDGE_CALL_GITHUB_TOKEN = "secret";
    prismaMock.judgeCall.count.mockImplementation(((args: { where: { issueNumber?: unknown } }) =>
      Promise.resolve(args.where.issueNumber ? 25 : 0)) as never);
    prismaMock.judgeCall.create.mockResolvedValue(savedRow());
    global.fetch = jest.fn();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    const result = await authedCaller().judgeCall.send(input);

    expect(result).toEqual({ id: "jc_1", filed: false, issueNumber: null, issueUrl: null });
    expect(prismaMock.judgeCall.create).toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("refuses past the hourly limit", async () => {
    prismaMock.judgeCall.count.mockResolvedValue(5);

    await expect(authedCaller().judgeCall.send(input)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(prismaMock.judgeCall.create).not.toHaveBeenCalled();
  });

  test("refuses a blank report and a screenshot that isn't a JPEG", async () => {
    await expect(authedCaller().judgeCall.send({ ...input, whatHappened: "   " })).rejects.toBeInstanceOf(TRPCError);
    await expect(
      authedCaller().judgeCall.send({ ...input, screenshot: "data:text/html;base64,PHNjcmlwdD4=" }),
    ).rejects.toBeInstanceOf(TRPCError);
  });
});

describe("judgeCall.mine", () => {
  test("flags fixed reports the reporter hasn't seen", async () => {
    delete process.env.JUDGE_CALL_GITHUB_TOKEN;
    prismaMock.judgeCall.findMany.mockResolvedValue([
      savedRow({ id: "a", status: "fixed", fixedAt: createdAt }),
      savedRow({ id: "b" }),
    ]);

    const result = await authedCaller().judgeCall.mine();

    expect(result.map((r) => [r.id, r.fixedUnseen])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(prismaMock.judgeCall.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId } }));
  });

  test("picks up a closed issue as fixed", async () => {
    process.env.JUDGE_CALL_GITHUB_TOKEN = "secret";
    prismaMock.judgeCall.findMany.mockResolvedValue([savedRow({ id: "a", issueNumber: 7 })]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ state: "closed", state_reason: "completed", closed_at: "2026-11-29T00:00:00Z" }),
    });
    prismaMock.judgeCall.update.mockResolvedValue(
      savedRow({ id: "a", issueNumber: 7, status: "fixed", fixedAt: new Date("2026-11-29T00:00:00Z") }),
    );

    const [report] = await authedCaller().judgeCall.mine();

    expect(report?.status).toBe("fixed");
    expect(report?.fixedUnseen).toBe(true);
    expect(prismaMock.judgeCall.update.mock.calls[0]?.[0]).toMatchObject({
      where: { id: "a" },
      data: { status: "fixed" },
    });
  });
});

test("markFixedSeen only touches the signed-in user's reports", async () => {
  prismaMock.judgeCall.updateMany.mockResolvedValue({ count: 1 });

  await authedCaller().judgeCall.markFixedSeen();

  expect(prismaMock.judgeCall.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { userId, status: "fixed", fixedSeenAt: null } }),
  );
});
