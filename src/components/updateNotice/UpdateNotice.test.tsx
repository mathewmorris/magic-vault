/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";

import UpdateNotice, { MIN_CHECK_GAP_MS } from "./UpdateNotice";

function answer(id: string, ok = true) {
  return jest.fn().mockResolvedValue({ ok, json: () => Promise.resolve({ id }) });
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
  delete (global as { fetch?: unknown }).fetch;
});

describe("UpdateNotice", () => {
  test("says nothing while the live deploy is this one", async () => {
    global.fetch = answer("dpl_same") as unknown as typeof fetch;

    render(<UpdateNotice buildId="dpl_same" />);
    await settle();

    expect(global.fetch).toHaveBeenCalledWith("/api/version", { cache: "no-store" });
    expect(screen.queryByRole("status", { name: "Update available" })).toBeNull();
  });

  test("shows the heads-up when a newer deploy is live", async () => {
    global.fetch = answer("dpl_new") as unknown as typeof fetch;

    render(<UpdateNotice buildId="dpl_old" />);
    await settle();

    const notice = screen.getByRole("status", { name: "Update available" });
    expect(notice.textContent).toContain("Refresh when you're ready");
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  test("Later hides it, and it stays hidden for that deploy", async () => {
    jest.useFakeTimers();
    global.fetch = answer("dpl_new") as unknown as typeof fetch;

    render(<UpdateNotice buildId="dpl_old" />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("status", { name: "Update available" })).toBeNull();

    // Coming back to the tab later checks again, but the same deploy stays quiet.
    jest.advanceTimersByTime(MIN_CHECK_GAP_MS + 1);
    fireEvent(window, new Event("focus"));
    await settle();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("status", { name: "Update available" })).toBeNull();
  });

  test("checks again when the tab comes back, but not more than once a minute", async () => {
    jest.useFakeTimers();
    global.fetch = answer("dpl_same") as unknown as typeof fetch;

    render(<UpdateNotice buildId="dpl_same" />);
    await settle();
    fireEvent(window, new Event("focus"));
    await settle();
    expect(global.fetch).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(MIN_CHECK_GAP_MS + 1);
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: () => Promise.resolve({ id: "dpl_new" }) });
    fireEvent(window, new Event("focus"));
    await settle();
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status", { name: "Update available" })).toBeTruthy();
  });

  test("stays quiet off Vercel, where the page has no id", async () => {
    global.fetch = answer("dpl_new") as unknown as typeof fetch;

    render(<UpdateNotice buildId="" />);
    await settle();

    expect(global.fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("status", { name: "Update available" })).toBeNull();
  });

  test("stays quiet when the check fails", async () => {
    global.fetch = answer("dpl_new", false) as unknown as typeof fetch;

    render(<UpdateNotice buildId="dpl_old" />);
    await settle();

    expect(screen.queryByRole("status", { name: "Update available" })).toBeNull();
  });
});
