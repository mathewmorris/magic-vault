import { toJpeg } from "html-to-image";

/** Anything with this attribute stays out of the screenshot (the widget itself). */
export const SKIP_ATTR = "data-judge-call-skip";

const MAX_WIDTH = 1280;
const MAX_BYTES = 1_200_000;
const TIMEOUT_MS = 8000;

/** A 1x1 transparent GIF for pictures the browser won't let us copy. */
const PLACEHOLDER =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("screenshot timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("couldn't read the screenshot"));
    img.src = src;
  });
}

/** Re-encodes smaller until the JPEG fits under MAX_BYTES. */
async function shrink(dataUrl: string): Promise<string> {
  if (dataUrl.length <= MAX_BYTES) return dataUrl;
  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  let scale = Math.min(1, MAX_WIDTH / img.width);
  let quality = 0.7;
  let out = dataUrl;
  for (let i = 0; i < 6 && out.length > MAX_BYTES; i++) {
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    out = canvas.toDataURL("image/jpeg", quality);
    scale *= 0.8;
    quality = Math.max(0.4, quality - 0.1);
  }
  return out;
}

/**
 * Whether the picture can copy this image. A cross-origin image without CORS
 * (Scryfall's mana symbols, for one) can't be read back, and trying logs a
 * CORS error in the reporter's console, so it's left out of the picture.
 */
export function canCopyImage(img: HTMLImageElement, origin = window.location.origin): boolean {
  const src = img.currentSrc || img.src;
  if (!src || src.startsWith("data:") || src.startsWith("blob:")) return true;
  if (img.crossOrigin !== null) return true;
  try {
    return new URL(src, origin).origin === origin;
  } catch {
    return false;
  }
}

/**
 * A JPEG of what's on screen right now, minus the Judge Call widget. Null if
 * the browser won't make one; the report goes without it.
 */
export async function captureViewport(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(1, MAX_WIDTH / width);
    const background = getComputedStyle(document.querySelector("main") ?? document.body).backgroundColor;
    const shot = await withTimeout(
      toJpeg(document.body, {
        quality: 0.7,
        width,
        height,
        pixelRatio,
        skipFonts: true,
        backgroundColor: background && background !== "rgba(0, 0, 0, 0)" ? background : "#ffffff",
        imagePlaceholder: PLACEHOLDER,
        style: {
          transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`,
          transformOrigin: "top left",
        },
        filter: (node) =>
          !(node instanceof Element && node.hasAttribute(SKIP_ATTR)) &&
          // Live video (the scanner's camera) can't be copied into a picture.
          !(node instanceof HTMLVideoElement) &&
          !(node instanceof HTMLImageElement && !canCopyImage(node)),
      }),
      TIMEOUT_MS,
    );
    return await shrink(shot);
  } catch {
    return null;
  }
}
