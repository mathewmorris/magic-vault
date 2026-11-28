/**
 * Where a "share" button sends someone. Each target is a plain link (the
 * site's own "share this" page), so it works without any app keys and opens
 * the post already filled in with the card's link.
 */
export type ShareTarget = "x" | "reddit" | "facebook" | "bluesky" | "sms" | "email";

export type ShareLink = {
  target: ShareTarget;
  label: string;
  href: string;
  /** Opens in a new tab (web sites), or stays put (sms: and mailto: hand off to an app). */
  newTab: boolean;
};

export type ShareInput = {
  /** Absolute URL of the page being shared. */
  url: string;
  /** Short line that goes with the link, like "Lightning Bolt on Magic Vault". */
  text: string;
};

const enc = encodeURIComponent;

export function shareLinks({ url, text }: ShareInput): ShareLink[] {
  return [
    {
      target: "x",
      label: "X",
      href: `https://x.com/intent/post?text=${enc(text)}&url=${enc(url)}`,
      newTab: true,
    },
    {
      target: "reddit",
      label: "Reddit",
      href: `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(text)}`,
      newTab: true,
    },
    {
      target: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
      newTab: true,
    },
    {
      target: "bluesky",
      label: "Bluesky",
      href: `https://bsky.app/intent/compose?text=${enc(`${text} ${url}`)}`,
      newTab: true,
    },
    {
      target: "sms",
      label: "Text",
      // "sms:?&body=" is the form both iPhone and Android Messages read.
      href: `sms:?&body=${enc(`${text} ${url}`)}`,
      newTab: false,
    },
    {
      target: "email",
      label: "Email",
      href: `mailto:?subject=${enc(text)}&body=${enc(url)}`,
      newTab: false,
    },
  ];
}

/** "Lightning Bolt on Magic Vault" */
export function cardShareText(cardName: string): string {
  return `${cardName} on Magic Vault`;
}

/**
 * Copies text to the clipboard. Uses the Clipboard API when the page is
 * allowed to, and falls back to a hidden text box + execCommand (older
 * Safari, http pages). Resolves true when the text was copied.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the old way.
  }
  if (typeof document === "undefined") return false;
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.position = "fixed";
  box.style.opacity = "0";
  document.body.appendChild(box);
  box.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    box.remove();
  }
}
