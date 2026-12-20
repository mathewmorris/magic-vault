import { type Page } from "@playwright/test";

/**
 * In CI, `next start`'s own image optimizer gets 400 from Scryfall's image
 * host. On Vercel the optimizer is Vercel's and the art loads.
 */
function isCiImageProxy(url: string) {
  return !!process.env.CI && url.includes("/_next/image");
}

/** A plain 146 x 204 card back, the size of Scryfall's small art. */
const CARD_STAND_IN = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAJIAAADMCAIAAAAXnW1eAAABPElEQVR42u3RQQkAAAwDsQrre/4lzcVgEDgFl7Sjd8UCbMImbNiETdiwCZuwCRs2YRM2bMImbNiETdiEDZuwCRs2YRM2bMImbMKGTdiEDZuwCRs2YRM2YcMmbMKGTdiEDZuwCZuwYRM2YcMmbMKGTdiETdiwCZuwYRM2YRM2bMImbNiETdiwCZuwCRs2YRM2bMImbNiETdiEDZuwCRs2YRM2bMImbMKGTdiEDZuwCRs2YRM2YcMmbMKGTdiEDZuwCZuwYRM2YcMmbMKGzQVswiZs2IRN2LAJm7AJGzZhEzZswiZs2IRN2IQNm7AJGzZhEzZswiZswoZN2IQNm7AJGzZhEzZhwyZswoZN2IQNm7AJm7BhEzZhwyZswoZN2IRN2LAJm7BhEzZhw+YCNmETNmzCJmzYhE3YhA2b7loDsF5bAl5XdAAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * In CI the image proxy's 400s arrive a moment after the page is up, and a
 * broken card picture changes height as it fails, so rows below it move.
 * Serve a card-sized stand-in there instead, so layout checks see the same
 * page every run. On Vercel and locally the real art loads.
 */
export async function steadyCardArt(page: Page) {
  if (!process.env.CI) return;
  await page.route("**/_next/image?**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: CARD_STAND_IN }),
  );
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
