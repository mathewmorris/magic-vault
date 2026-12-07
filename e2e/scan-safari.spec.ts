/**
 * Does the AI scanner load in Safari's engine? Opens /scan in Playwright's
 * WebKit made to look like an iPhone and waits for the scanner to finish
 * loading or fall back to reading card names. Chromium can't show this: a
 * real iPhone fell back to the name reader after PR 166 while Chromium with
 * an iPhone's user agent loaded fine.
 *
 * Runs in CI ("Scanner in a browser" in .github/workflows/ci.yml) with the
 * "webkit" project in playwright.config.ts, after the Chromium scan runs.
 * There's no camera here, so it only checks loading. Prints what the page
 * logged about WebAssembly, ONNX Runtime and the models, and the reason when
 * the scanner gave up.
 */
import { expect, test } from "@playwright/test";

/** How long the models get to download and start. */
const LOAD_TIMEOUT_MS = 240_000;

test("the AI scanner loads in WebKit on an iPhone", async ({ page, browserName }) => {
  test.skip(browserName !== "webkit", "Safari's engine only");
  test.setTimeout(LOAD_TIMEOUT_MS + 60_000);

  const started = Date.now();
  const timeline: string[] = [];
  const mark = (what: string) => timeline.push(`${((Date.now() - started) / 1000).toFixed(1)}s ${what}`);
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning" || /wasm|onnx|ort|model|scanner|opencv|tesseract/i.test(message.text())) {
      mark(`console.${message.type()}: ${message.text().slice(0, 500)}`);
    }
  });
  page.on("pageerror", (error) => mark(`page error: ${error.message.slice(0, 500)}`));
  page.on("requestfailed", (request) => mark(`failed to load: ${request.url().slice(0, 200)} (${request.failure()?.errorText ?? "?"})`));
  page.on("request", (request) => {
    const name = /onnxruntime-web@[^/]+\/dist\/(ort-wasm[^?]*)/.exec(request.url())?.[1];
    if (name) mark(`ONNX Runtime file: ${name}`);
  });

  try {
    await page.goto("/scan");
    mark("opened /scan");
    mark(
      `browser: ${await page.evaluate(
        () =>
          `crossOriginIsolated=${String(globalThis.crossOriginIsolated)}, SharedArrayBuffer=${typeof SharedArrayBuffer}, WebAssembly=${typeof WebAssembly}, gpu=${"gpu" in navigator}`,
      )}`,
    );

    const loading = page.getByRole("status").filter({ hasText: /Loading the card scanner/ });
    const fellBack = page.getByText(/reads card names instead/);
    let lastText = "";
    let sawLoading = false;
    while (Date.now() - started < LOAD_TIMEOUT_MS) {
      if (await fellBack.isVisible()) break;
      // The loading text shows once the scanner's code is in, and goes once the models are.
      const text = (await loading.textContent({ timeout: 2000 }).catch(() => null))?.trim() ?? "";
      if (text !== lastText) {
        mark(text ? text.slice(0, 200) : "no loading status");
        lastText = text;
      }
      if (text) sawLoading = true;
      else if (sawLoading || Date.now() - started > 30_000) break;
      await page.waitForTimeout(1000);
    }
    if (await fellBack.isVisible()) {
      const reason = await page.getByTestId("scan-unavailable-reason").textContent().catch(() => null);
      mark(`fell back to the name reader: ${reason ?? "no reason shown"}`);
    } else {
      mark("scanner loaded");
    }
    await expect(fellBack, "the AI scanner loads instead of falling back").toHaveCount(0);
    await expect(loading, "and finishes loading").toBeHidden();
  } finally {
    const summary = timeline.join("\n");
    console.log(summary);
    // A GitHub annotation, so the finding shows on the PR's checks.
    console.log(`::notice title=Scanner in WebKit (iPhone)::${summary.replace(/%/g, "%25").replace(/\r?\n/g, "%0A")}`);
  }
});
