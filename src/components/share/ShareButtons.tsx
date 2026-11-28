"use client";

import { useEffect, useRef, useState } from "react";

import { copyText, shareLinks, type ShareTarget } from "~/utils/share";

import { CheckIcon, LinkIcon, ShareIcon, TARGET_ICONS } from "./ShareIcons";

type ShareButtonsProps = {
  /** Absolute URL to share. */
  url: string;
  /** Line that goes with the link, like "Lightning Bolt on Magic Vault". */
  text: string;
  /** Section heading, like "Share this card". */
  heading?: string;
};

/** How long "Copied" stays on the button. */
export const COPIED_MS = 2000;

/** Big tap targets: at least 48px tall, the size phones recommend for thumbs. */
const BUTTON =
  "flex min-h-[48px] items-center justify-center gap-2 rounded-lg border px-3 py-2 font-semibold transition " +
  "border-gray-300 hover:border-pink-500 hover:text-pink-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-400 " +
  "dark:border-gray-600 dark:hover:border-pink-300 dark:hover:text-pink-300";

const PRIMARY =
  "flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-base font-semibold transition " +
  "bg-purple-700 text-white hover:bg-pink-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-400 " +
  "dark:bg-purple-900 dark:hover:bg-pink-800 dark:hover:drop-shadow-glow";

type Device = { canShare: boolean; phone: boolean };

/**
 * One-tap sharing for a public page.
 *
 * - Phones (anything with the Web Share API) get a big Share button that opens
 *   the phone's own share sheet: Messages, Discord, WhatsApp, whatever's
 *   installed.
 * - Everyone gets Copy link, which is how a link gets into Discord on desktop.
 * - Then plain links to post on X, Reddit, Facebook, Bluesky, or send by text
 *   (phones only) or email. The shared link shows the card's preview image.
 */
export default function ShareButtons({ url, text, heading = "Share" }: ShareButtonsProps) {
  // Unknown until the browser says, so the server's HTML and the first render
  // match. Then the Share button and Text link show where they work.
  const [device, setDevice] = useState<Device>({ canShare: false, phone: false });
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const canShare =
      typeof navigator.share === "function" &&
      (typeof navigator.canShare !== "function" || navigator.canShare({ url }));
    const phone = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    setDevice({ canShare, phone });
  }, [url]);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function onCopy() {
    const ok = await copyText(url);
    setCopyFailed(!ok);
    setCopied(ok);
    clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }

  async function onShare() {
    try {
      await navigator.share({ title: text, text, url });
    } catch (err) {
      // Closing the share sheet throws AbortError; that's not a problem.
      if (err instanceof Error && err.name === "AbortError") return;
      // Anything else (blocked, unsupported data): copy the link instead.
      await onCopy();
    }
  }

  const hidden: ShareTarget[] = device.phone ? [] : ["sms"];
  const links = shareLinks({ url, text }).filter((link) => !hidden.includes(link.target));

  return (
    <section aria-labelledby="share-heading" className="flex w-full max-w-[400px] flex-col gap-2">
      <h2 id="share-heading" className="text-lg font-semibold">
        {heading}
      </h2>
      <div className="flex gap-2">
        {device.canShare && (
          <button type="button" className={PRIMARY} onClick={() => void onShare()}>
            <ShareIcon />
            Share
          </button>
        )}
        <button
          type="button"
          className={device.canShare ? `${BUTTON} flex-1` : PRIMARY}
          onClick={() => void onCopy()}
          aria-describedby="share-copy-status"
        >
          {copied ? <CheckIcon /> : <LinkIcon />}
          {copied ? "Copied!" : "Copy link"}
        </button>
      </div>
      <p id="share-copy-status" role="status" aria-live="polite" className="text-sm text-gray-500 dark:text-gray-400">
        {copied
          ? "Link copied. Paste it in Discord, a group chat, anywhere."
          : copyFailed
            ? `Couldn't copy. Here's the link: ${url}`
            : "Paste it in Discord, a group chat, anywhere. It shows the card."}
      </p>
      <ul className="grid grid-cols-3 gap-2" aria-label="Share on">
        {links.map((link) => {
          const Icon = TARGET_ICONS[link.target];
          return (
            <li key={link.target}>
              <a
                href={link.href}
                className={`${BUTTON} w-full`}
                {...(link.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              >
                <Icon />
                {link.label}
                <span className="sr-only">
                  {link.target === "sms" || link.target === "email" ? " this link" : " (opens in a new tab)"}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
