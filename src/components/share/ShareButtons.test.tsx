/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";

import ShareButtons, { COPIED_MS } from "./ShareButtons";

const url = "https://magic-vault.mathewmorris.com/card/abc";
const text = "Lightning Bolt on Magic Vault";

type Nav = { share?: unknown; canShare?: unknown; clipboard?: unknown };

function setNavigator(values: Nav) {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  }
}

function setPointer(coarse: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: coarse && query === "(pointer: coarse)",
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
}

beforeEach(() => {
  setNavigator({ share: undefined, canShare: undefined, clipboard: undefined });
  setPointer(false);
});

afterEach(() => {
  jest.useRealTimers();
});

/** Clicks and lets the click's promises (share sheet, clipboard) settle. */
async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
    await Promise.resolve();
  });
}

test("desktop: Copy link is the big button, no Share or Text", () => {
  render(<ShareButtons url={url} text={text} heading="Share this card" />);

  expect(screen.getByRole("heading", { name: "Share this card" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Share$/ })).toBeNull();
  expect(screen.getByRole("button", { name: /Copy link/ })).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Text/ })).toBeNull();
  for (const name of ["X", "Reddit", "Facebook", "Bluesky", "Email"]) {
    expect(screen.getByRole("link", { name: new RegExp(`^${name}`) })).toBeTruthy();
  }
});

test("site links open in a new tab and say so", () => {
  render(<ShareButtons url={url} text={text} />);
  const x = screen.getByRole("link", { name: "X (opens in a new tab)" });
  expect(x.getAttribute("target")).toBe("_blank");
  expect(x.getAttribute("rel")).toBe("noopener noreferrer");
  expect(screen.getByRole("link", { name: "Email this link" }).getAttribute("target")).toBeNull();
});

test("phone: Share opens the share sheet with the card's link", async () => {
  const share = jest.fn().mockResolvedValue(undefined);
  setNavigator({ share, canShare: () => true });
  setPointer(true);
  render(<ShareButtons url={url} text={text} />);

  await click(screen.getByRole("button", { name: "Share" }));
  expect(share).toHaveBeenCalledWith({ title: text, text, url });
  expect(screen.getByRole("link", { name: "Text this link" })).toBeTruthy();
});

test("closing the share sheet is quiet", async () => {
  const abort = Object.assign(new Error("Share canceled"), { name: "AbortError" });
  const writeText = jest.fn();
  setNavigator({ share: jest.fn().mockRejectedValue(abort), clipboard: { writeText } });
  render(<ShareButtons url={url} text={text} />);

  await click(screen.getByRole("button", { name: "Share" }));
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /Copy link/ })).toBeTruthy();
});

test("a share sheet that fails copies the link instead", async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  setNavigator({ share: jest.fn().mockRejectedValue(new Error("nope")), clipboard: { writeText } });
  render(<ShareButtons url={url} text={text} />);

  await click(screen.getByRole("button", { name: "Share" }));
  expect(writeText).toHaveBeenCalledWith(url);
  expect(screen.getByRole("button", { name: /Copied!/ })).toBeTruthy();
});

test("Copy link copies, says Copied, then goes back", async () => {
  jest.useFakeTimers();
  const writeText = jest.fn().mockResolvedValue(undefined);
  setNavigator({ clipboard: { writeText } });
  render(<ShareButtons url={url} text={text} />);

  await click(screen.getByRole("button", { name: /Copy link/ }));
  expect(writeText).toHaveBeenCalledWith(url);
  expect(screen.getByRole("button", { name: /Copied!/ })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("Link copied");

  act(() => {
    jest.advanceTimersByTime(COPIED_MS);
  });
  expect(screen.getByRole("button", { name: /Copy link/ })).toBeTruthy();
});

test("when copying fails it shows the link to copy by hand", async () => {
  document.execCommand = jest.fn().mockReturnValue(false);
  render(<ShareButtons url={url} text={text} />);

  await click(screen.getByRole("button", { name: /Copy link/ }));
  expect(screen.getByRole("status").textContent).toContain(url);
});
