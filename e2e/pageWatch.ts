import { type Page } from "@playwright/test";

/**
 * In CI, `next start`'s own image optimizer gets 400 from Scryfall's image
 * host. On Vercel the optimizer is Vercel's and the art loads.
 */
function isCiImageProxy(url: string) {
  return !!process.env.CI && url.includes("/_next/image");
}

/** Requests that only fail off Vercel: analytics under /_vercel/ and the CI image proxy. */
export function isOffVercelOnly(url: string) {
  if (isCiImageProxy(url)) return true;
  try {
    return new URL(url).pathname.startsWith("/_vercel/");
  } catch {
    return false;
  }
}

/** Page errors, console errors, and failed or 4xx/5xx requests the page made. */
export function watchPage(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const where = msg.location().url;
    if (isOffVercelOnly(where)) return;
    // tRPC logs a request the page dropped on its way to the next page as
    // "Failed to fetch". The request itself is still checked below, where a
    // real network failure shows up as anything other than ERR_ABORTED.
    if (msg.text().includes("TRPCClientError: Failed to fetch")) return;
    problems.push(`console: ${msg.text()} (${where})`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    // Next aborts prefetches it no longer needs when the page moves on.
    if (failure.includes("ERR_ABORTED")) return;
    if (isOffVercelOnly(request.url())) return;
    problems.push(`failed: ${request.url()} ${failure}`);
  });
  page.on("response", (response) => {
    if (isOffVercelOnly(response.url())) return;
    const url = new URL(response.url());
    const sameSite = url.origin === new URL(page.url() || "http://x").origin;
    // Card art and pictures come straight from Scryfall's CDN.
    const scryfall = url.hostname.endsWith("scryfall.io");
    if ((sameSite || scryfall) && response.status() >= 400) {
      problems.push(`${response.status()} ${url.href}`);
    }
  });
  return problems;
}

/** Every image on screen right now has loaded (lazy ones further down aren't counted). */
export async function brokenImagesInView(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const inView = () =>
      [...document.images].filter((img) => {
        const box = img.getBoundingClientRect();
        return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
      });
    // Wait up to 10 s for images that are still coming in.
    for (let i = 0; i < 50 && inView().some((img) => !img.complete); i++) {
      await new Promise((done) => setTimeout(done, 200));
    }
    return inView()
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src);
  });
}
