/**
 * @jest-environment jsdom
 */
import { cardShareText, copyText, shareLinks } from "./share";

const url = "https://magic-vault.mathewmorris.com/card/c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c";
const text = cardShareText("Fire // Ice");

function link(target: string) {
  const found = shareLinks({ url, text }).find((l) => l.target === target);
  if (!found) throw new Error(`no ${target} link`);
  return found;
}

test("share text names the card and the site", () => {
  expect(text).toBe("Fire // Ice on Magic Vault");
});

test("every site link carries the page URL, encoded", () => {
  for (const l of shareLinks({ url, text })) {
    expect(l.href).toContain(encodeURIComponent(url));
  }
});

test("X, Reddit, Facebook and Bluesky open their own share pages in a new tab", () => {
  const x = new URL(link("x").href);
  expect(x.origin + x.pathname).toBe("https://x.com/intent/post");
  expect(x.searchParams.get("url")).toBe(url);
  expect(x.searchParams.get("text")).toBe(text);

  const reddit = new URL(link("reddit").href);
  expect(reddit.origin + reddit.pathname).toBe("https://www.reddit.com/submit");
  expect(reddit.searchParams.get("title")).toBe(text);

  const facebook = new URL(link("facebook").href);
  expect(facebook.searchParams.get("u")).toBe(url);

  const bluesky = new URL(link("bluesky").href);
  expect(bluesky.origin + bluesky.pathname).toBe("https://bsky.app/intent/compose");
  expect(bluesky.searchParams.get("text")).toBe(`${text} ${url}`);

  for (const target of ["x", "reddit", "facebook", "bluesky"]) {
    expect(link(target).newTab).toBe(true);
  }
});

test("text and email hand off to the phone's apps, same tab", () => {
  expect(link("sms").href).toBe(`sms:?&body=${encodeURIComponent(`${text} ${url}`)}`);
  expect(link("email").href).toBe(
    `mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(url)}`,
  );
  expect(link("sms").newTab).toBe(false);
  expect(link("email").newTab).toBe(false);
});

describe("copyText", () => {
  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  });

  test("uses the Clipboard API when it's there", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    await expect(copyText(url)).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith(url);
  });

  test("falls back to execCommand when the Clipboard API refuses", async () => {
    const writeText = jest.fn().mockRejectedValue(new Error("NotAllowedError"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const execCommand = jest.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    await expect(copyText(url)).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
    // The hidden text box is cleaned up.
    expect(document.querySelector("textarea")).toBeNull();
  });

  test("says so when nothing can copy", async () => {
    document.execCommand = jest.fn().mockReturnValue(false);
    await expect(copyText(url)).resolves.toBe(false);
  });
});
