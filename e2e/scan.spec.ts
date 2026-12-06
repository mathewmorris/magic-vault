/**
 * The AI scanner in a real browser: signs in as test users, opens /scan with
 * a fake camera showing a real card, and checks the scanner loads past 0%,
 * the camera plays, nothing fails to load, and the card gets added.
 *
 * Runs in CI ("Scanner in a browser" in .github/workflows/ci.yml), which
 * builds the app with the scanner on, seeds the card with
 * e2e/scan/seed-cards.mjs and makes the fake camera video. Skipped without
 * E2E_FAKE_CAMERA and E2E_SCAN_TARGET.
 *
 * Runs: the card upright, the card going in and out of focus like a
 * phone refocusing (E2E_FAKE_CAMERA_REFOCUS), wobbling in a hand
 * (E2E_FAKE_CAMERA_HELD; once added it must not be read again), held upside down
 * (E2E_FAKE_CAMERA_FLIPPED), with WebGPU switched on (SwiftShader, a software
 * GPU, since Android phones run the models on WebGPU and headless Chromium otherwise
 * has none), on an iPhone (the light WASM-only scanner), an older card with no set code on it (E2E_FAKE_CAMERA_OLD,
 * E2E_OLD_TARGET), which may be added on its own or picked from the list the
 * scanner shows when it isn't sure which printing it is. Another
 * calibrates focus first, on a camera made to look like a desktop webcam
 * whose lens can be set by hand (focusWebcamStub), checks the lens is held
 * still through the scan and that the setting comes back after a reload.
 * Another is Mat's own Goblin Piledriver (Onslaught #205) from a frame of
 * his webcam (E2E_FAKE_CAMERA_ONS, E2E_ONS_TARGET), which the scanner used to
 * read as the Magic Online promo. Then a deck run, and snap mode: the card is
 * snapped into the queue, added there once it's worked out, and the card
 * left in view isn't snapped again. Last, the card in a clear and a black
 * sleeve with glare across it (E2E_FAKE_CAMERA_CLEAR_SLEEVE,
 * E2E_FAKE_CAMERA_BLACK_SLEEVE).
 *
 * Findings are also printed as GitHub annotations, so they show on the PR's
 * checks without opening the log.
 */
import { chromium, expect, test, type CDPSession, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const videoFile = process.env.E2E_FAKE_CAMERA;
const flippedVideoFile = process.env.E2E_FAKE_CAMERA_FLIPPED ?? videoFile;
const refocusVideoFile = process.env.E2E_FAKE_CAMERA_REFOCUS;
const heldVideoFile = process.env.E2E_FAKE_CAMERA_HELD;
const oldVideoFile = process.env.E2E_FAKE_CAMERA_OLD;
const onsVideoFile = process.env.E2E_FAKE_CAMERA_ONS;
const clearSleeveVideoFile = process.env.E2E_FAKE_CAMERA_CLEAR_SLEEVE;
const blackSleeveVideoFile = process.env.E2E_FAKE_CAMERA_BLACK_SLEEVE;

type Target = { name: string; set: string; collectorNumber: string };
function readTarget(file: string | undefined): Target | null {
  return file ? (JSON.parse(readFileSync(file, "utf8")) as Target) : null;
}
const target = readTarget(process.env.E2E_SCAN_TARGET);
const oldTarget = readTarget(process.env.E2E_OLD_TARGET);
const onsTarget = readTarget(process.env.E2E_ONS_TARGET);

/** How long the models get to download and start. */
const LOAD_TIMEOUT_MS = 150_000;
/** How long, once loaded, the scanner gets to find and add the card. */
const ADD_TIMEOUT_MS = 90_000;
/** How long a card left in view must go without being read again. */
const QUIET_MS = 8_000;

test.skip(!videoFile || !target, "Needs E2E_FAKE_CAMERA and E2E_SCAN_TARGET (see the CI job)");

function cameraArgs(video: string | undefined): string[] {
  return [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${video ?? ""}`,
  ];
}

/** iPhone Safari on iOS 26, for the light scanner path. */
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";

/** WebGPU on SwiftShader, so the WebGPU path runs without a real GPU. */
const WEBGPU_ARGS = [
  "--enable-unsafe-webgpu",
  "--enable-unsafe-swiftshader",
  "--use-webgpu-adapter=swiftshader",
  "--enable-dawn-features=allow_unsafe_apis",
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function annotate(level: "error" | "warning" | "notice", title: string, lines: string[]) {
  const escape = (text: string) => text.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
  console.log(`::${level} title=${escape(title)}::${escape(lines.join("\n").slice(0, 6000))}`);
}

/**
 * Requests that fail in a healthy page: Next cancels link prefetches when the
 * page navigates, and Vercel's analytics script only exists on Vercel.
 */
const EXPECTED_FAILURES = [/[?&]_rsc=/, /\/_vercel\/insights\//];
const expected = (text: string) => EXPECTED_FAILURES.some((pattern) => pattern.test(text));

/** Everything that went wrong in the page: errors, failed and refused requests. */
function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const where = message.location().url;
    if (expected(where)) return;
    problems.push(`console.error: ${message.text()}${where ? ` (${where})` : ""}`);
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("requestfailed", (request) => {
    if (!expected(request.url()))
      problems.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? "unknown"})`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !expected(response.url()))
      problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  return problems;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([promise, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);
}

/** True when the page's main thread answers within `ms`. */
async function responsive(page: Page, ms = 3000): Promise<boolean> {
  return (await withTimeout(page.evaluate(() => true), ms)) === true;
}

type CallFrame = {
  functionName: string;
  url: string;
  location: { scriptId: string; lineNumber: number; columnNumber: number };
};

/** Maps a frame in a built chunk back to its source, using the chunk's .map. */
async function original(page: Page, frame: CallFrame): Promise<string | null> {
  if (!frame.url.startsWith("http")) return null;
  try {
    const response = await page.request.get(`${frame.url}.map`);
    if (!response.ok()) return null;
    const { SourceMapConsumer } = await import("source-map-js");
    const consumer = new SourceMapConsumer(JSON.parse(await response.text()) as never);
    const pos = consumer.originalPositionFor({
      line: frame.location.lineNumber + 1,
      column: frame.location.columnNumber,
    });
    return pos.source ? `${pos.source}:${pos.line ?? "?"}:${pos.column ?? "?"}${pos.name ? ` (${pos.name})` : ""}` : null;
  } catch {
    return null;
  }
}

/**
 * Pauses the page's main thread and says where it is: the way to tell which
 * part of the scanner is spinning when the page stops answering.
 */
async function mainThreadStack(page: Page): Promise<string[]> {
  let cdp: CDPSession | null = null;
  try {
    cdp = await page.context().newCDPSession(page);
    const session = cdp;
    const paused = new Promise<{ callFrames: CallFrame[] }>((resolve) =>
      session.once("Debugger.paused", (event) => resolve(event as { callFrames: CallFrame[] })),
    );
    await withTimeout(session.send("Debugger.enable"), 10_000);
    await withTimeout(session.send("Debugger.pause"), 10_000);
    const event = await withTimeout(paused, 15_000);
    if (event === "timeout") return ["(the debugger couldn't pause the page)"];
    const lines: string[] = [];
    for (const frame of event.callFrames.slice(0, 12)) {
      const { lineNumber, columnNumber, scriptId } = frame.location;
      const mapped = await original(page, frame);
      let snippet = "";
      if (!mapped) {
        const source = await withTimeout(session.send("Debugger.getScriptSource", { scriptId }), 5000);
        if (source !== "timeout") {
          const line = source.scriptSource.split("\n")[lineNumber] ?? "";
          snippet = ` near: ${line.slice(Math.max(0, columnNumber - 80), columnNumber + 80)}`;
        }
      }
      lines.push(
        `at ${frame.functionName || "(anonymous)"} ${frame.url.split("/").slice(-2).join("/")}:${lineNumber + 1}:${columnNumber}` +
          (mapped ? ` = ${mapped}` : snippet),
      );
    }
    await withTimeout(session.send("Debugger.resume"), 5000);
    return lines;
  } catch (error) {
    return [`(couldn't read the stack: ${error instanceof Error ? error.message : String(error)})`];
  } finally {
    await cdp?.detach().catch(() => undefined);
  }
}

/**
 * Makes the fake camera look like a desktop webcam whose lens a page can set
 * (focusMode manual, focusDistance 0 to 250), and records every focus change
 * in window.__focusCalls. Chromium's fake camera ignores focus, so sharpness
 * doesn't change with it; this checks the flow, not the optics.
 */
function focusWebcamStub() {
  const proto = MediaStreamTrack.prototype;
  const lens = new WeakMap<MediaStreamTrack, Record<string, unknown>>();
  const state = (track: MediaStreamTrack) => {
    let s = lens.get(track);
    if (!s) {
      s = { focusMode: "continuous", focusDistance: 120 };
      lens.set(track, s);
    }
    return s;
  };
  const calls: string[] = [];
  (window as unknown as { __focusCalls: string[] }).__focusCalls = calls;
  /* eslint-disable @typescript-eslint/unbound-method -- each is called with .call(this) */
  const capabilities = proto.getCapabilities;
  const settings = proto.getSettings;
  const apply = proto.applyConstraints;
  /* eslint-enable @typescript-eslint/unbound-method */
  proto.getCapabilities = function (this: MediaStreamTrack) {
    const caps = capabilities.call(this);
    return this.kind === "video"
      ? ({ ...caps, focusMode: ["manual", "continuous"], focusDistance: { min: 0, max: 250, step: 5 } } as MediaTrackCapabilities)
      : caps;
  };
  proto.getSettings = function (this: MediaStreamTrack) {
    const current = settings.call(this);
    return this.kind === "video" ? ({ ...current, ...state(this) } as MediaTrackSettings) : current;
  };
  proto.applyConstraints = function (this: MediaStreamTrack, constraints?: MediaTrackConstraints) {
    if (this.kind !== "video") return apply.call(this, constraints);
    const set = (constraints?.advanced?.[0] ?? {}) as Record<string, unknown>;
    calls.push(JSON.stringify(set));
    Object.assign(state(this), set);
    return Promise.resolve();
  };
}

type ScanCase = {
  /** Test user (src/server/previewLogin/testUsers.ts). */
  id: string;
  label: string;
  video: string | undefined;
  webGpu?: boolean;
  /** The card in the video, when it isn't the usual one. */
  card?: Target | null;
  /** The scanner may ask which printing instead of adding on its own; pick it. */
  mayAsk?: boolean;
  /** Once added, the card stays in view: it must not be read again. */
  staysQuiet?: boolean;
  /** Calibrate focus first, on a webcam whose lens can be set (focusWebcamStub). */
  calibrate?: boolean;
  /** Scan it in a deck run: start the run, scan, finish, check the end screen. */
  deckRun?: boolean;
  /** Snap mode: switch it on, wait for the snap in the queue and for it to be added there. */
  snapMode?: boolean;
  /** Open /scan?view=user: what regular users see, with none of the debug view. */
  userView?: boolean;
  /** Once added, open the Teach panel: the scan is graded part by part and opens in the Teach view. */
  teach?: boolean;
  /**
   * Say it's an iPhone: the scanner must load the WASM-only ONNX Runtime
   * (not the ~30 MB WebGPU build) and still add the card.
   */
  iPhone?: boolean;
  /** The card is in a sleeve: once added, note what the detector said and picture the camera. */
  sleeve?: "clear" | "black";
};

const CASES: ScanCase[] = [
  { id: "preview-user-newcomer", label: "Nova, no collections yet", video: videoFile },
  { id: "preview-user-collector", label: "Casey, has collections", video: videoFile, teach: true },
  { id: "preview-user-collector", label: "Casey, camera refocusing", video: refocusVideoFile },
  { id: "preview-user-newcomer", label: "Nova, card held in a hand", video: heldVideoFile, staysQuiet: true },
  { id: "preview-user-deckbuilder", label: "Dana, card held upside down", video: flippedVideoFile },
  { id: "preview-user-vintage", label: "Vic, on WebGPU", video: videoFile, webGpu: true },
  { id: "preview-user-newcomer", label: "Nova, on an iPhone", video: videoFile, iPhone: true },
  { id: "preview-user-vintage", label: "Vic, older card", video: oldVideoFile, card: oldTarget, mayAsk: true },
  { id: "preview-user-collector", label: "Casey, focus calibrated first", video: videoFile, calibrate: true },
  { id: "preview-user-vintage", label: "Vic, Mat's Goblin Piledriver (ONS 205)", video: onsVideoFile, card: onsTarget, mayAsk: true },
  { id: "preview-user-deckbuilder", label: "Dana, in a deck run", video: videoFile, deckRun: true },
  { id: "preview-user-collector", label: "Casey, in snap mode", video: videoFile, snapMode: true },
  { id: "preview-user-newcomer", label: "Nova, snap mode as a regular user", video: videoFile, snapMode: true, userView: true },
  { id: "preview-user-collector", label: "Casey, card in a clear sleeve with glare", video: clearSleeveVideoFile, sleeve: "clear" },
  { id: "preview-user-deckbuilder", label: "Dana, card in a black sleeve with glare", video: blackSleeveVideoFile, sleeve: "black" },
];

// Each case needs its own camera video (a browser launch flag), so each
// launches its own browser instead of sharing the worker's. A case whose
// video wasn't made (an older CI setup) is skipped.
for (const user of CASES) defineScanTest(user);

function defineScanTest(user: ScanCase) {
  const card = user.card === undefined ? target : user.card;
  test(`scans ${card?.name ?? "a card"} hands-free as ${user.label}`, async ({ baseURL }) => {
    test.skip(!user.video || !card, "This case's video or card wasn't made");
    test.setTimeout(LOAD_TIMEOUT_MS + ADD_TIMEOUT_MS + 60_000);
    const browser = await chromium.launch({
      args: [...cameraArgs(user.video), ...(user.webGpu ? WEBGPU_ARGS : [])],
    });
    const context = await browser.newContext({
      baseURL,
      permissions: ["camera"],
      ...(user.iPhone ? { userAgent: IPHONE_UA } : {}),
    });
    if (user.calibrate) await context.addInitScript(focusWebcamStub);
    const page = await context.newPage();
    const problems = watchProblems(page);
    const timeline: string[] = [];
    const started = Date.now();
    const mark = (what: string) => timeline.push(`${((Date.now() - started) / 1000).toFixed(1)}s ${what}`);
    // Which ONNX Runtime .wasm loaded: the WebGPU build's (jsep) or the plain one.
    // The context sees a worker's requests too, not just the page's.
    const ortWasm: string[] = [];
    context.on("request", (request) => {
      const name = /onnxruntime-web@[^/]+\/dist\/(ort-wasm[^?]*)/.exec(request.url())?.[1];
      if (name) ortWasm.push(name);
    });
    // Which backend ran the models, and any switch from WebGPU to WASM.
    page.on("console", (message) => {
      if (/webgpu|wasm/i.test(message.text())) mark(`console.${message.type()}: ${message.text().slice(0, 300)}`);
    });

    try {
      const signIn = await page.request.post("/api/preview-login", {
        form: { userId: user.id },
        maxRedirects: 0,
      });
      expect(signIn.status(), "test-user sign-in").toBe(303);
      mark("signed in");

      await page.goto(user.userView ? "/scan?view=user" : "/scan");
      mark(user.userView ? "opened /scan?view=user" : "opened /scan");
      const gpu = await page.evaluate(async () => {
        const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
        if (!nav.gpu) return "no navigator.gpu";
        const adapter = (await nav.gpu.requestAdapter().catch(() => null)) as {
          features: Iterable<string>;
        } | null;
        if (!adapter) return "no WebGPU adapter";
        return `WebGPU adapter found (features: ${[...adapter.features].sort().join(", ") || "none"})`;
      });
      mark(gpu);
      if (user.webGpu) expect(gpu, "this run needs WebGPU to test the WebGPU path").toMatch(/^WebGPU adapter found/);

      // Progress while the models load, so a stall shows where it stopped.
      const loading = page.getByRole("status").filter({ hasText: /Loading the card scanner/ });
      let lastText = "";
      let lastChange = Date.now();
      let sampled = false;
      while (Date.now() - started < LOAD_TIMEOUT_MS) {
        if (!(await responsive(page))) {
          mark("the page stopped responding (main thread busy); where it's stuck:");
          timeline.push(...(await mainThreadStack(page)));
          throw new Error("The page froze while the scanner loaded");
        }
        if (!(await loading.isVisible())) break;
        // A slow read while the models start isn't the end of loading.
        const text = (await loading.textContent({ timeout: 5000 }).catch(() => null))?.trim() ?? lastText;
        if (text !== lastText) {
          mark(text);
          lastChange = Date.now();
        } else if (!sampled && Date.now() - lastChange > 30_000) {
          // Still answering but not moving: show what it's waiting in.
          sampled = true;
          mark("no progress for 30s; main thread right now:");
          timeline.push(...(await mainThreadStack(page)));
        }
        lastText = text;
        await page.waitForTimeout(1000);
      }
      await expect(loading, "the scanner finished loading").toBeHidden({ timeout: 1000 });
      mark("scanner loaded");
      await expect(page.getByText(/reads card names instead/), "no fallback to the name reader").toHaveCount(0);

      await page.waitForFunction(
        () => {
          const video = document.querySelector("video");
          return !!video && video.videoWidth > 0 && !video.paused;
        },
        undefined,
        { timeout: 15_000 },
      );
      mark("camera playing");

      const focusPanel = page.getByTestId("focus-calibration");
      const focusStatus = page.getByTestId("focus-status");
      const focusDone = page.getByTestId("focus-done");
      if (user.calibrate) {
        // A camera whose lens can be set, never calibrated: focus comes first.
        await expect(focusPanel, "the focus step opens by itself").toHaveAttribute("open", "", { timeout: 10_000 });
        await expect(page.getByTestId("focus-sharpness"), "the meter reads the picture").not.toHaveText("...", {
          timeout: 10_000,
        });
        await page.getByRole("button", { name: "Find best focus" }).click();
        await expect(focusStatus, "focus found, held and saved").toHaveText("held, saved for this camera", {
          timeout: 60_000,
        });
        const saved = await page.evaluate(() =>
          Object.keys(localStorage).filter((key) => key.startsWith("magic-vault:scan:focus:")),
        );
        expect(saved, "the focus is saved for this camera").toHaveLength(1);
        mark(`focus calibrated: ${(await focusStatus.textContent()) ?? ""}; ${(await page.getByTestId("focus-message").textContent()) ?? ""}`);
        const panelShot = await focusPanel.screenshot({ type: "png" }).catch(() => null);
        if (panelShot) console.log(`E2E_IMAGE focus-panel ${user.id} data:image/png;base64,${panelShot.toString("base64")}`);
        await page.evaluate(() => {
          (window as unknown as { __focusCalls: string[] }).__focusCalls.length = 0;
        });
        await focusDone.click();
        await expect(focusPanel).not.toHaveAttribute("open", "");
      } else if (await focusDone.isVisible()) {
        // The fake camera offers manual focus here: skip the focus step.
        mark("focus step offered; skipping it");
        await focusDone.click();
      }

      const deckRun = page.getByTestId("deck-run");
      if (user.deckRun) {
        await page.getByRole("button", { name: "Start deck run" }).click();
        await expect(page.getByTestId("deck-run-timer"), "the run's clock is going").toBeVisible();
        mark("deck run started");
      }

      const snapQueue = page.getByTestId("snap-queue");
      const snapItems = page.getByTestId("snap-item");
      const snapSummary = page.getByTestId("snap-summary");
      let snapSeen = false;
      if (user.snapMode) {
        const toggle = page.getByTestId("snap-mode-toggle");
        await expect(toggle, "snap mode can be switched on").toBeEnabled({ timeout: 10_000 });
        await toggle.check();
        await expect(snapQueue, "the snap queue shows").toBeVisible();
        mark("snap mode on");
      }

      // What the scanner says while it works, so a miss shows where it gave up.
      // In snap mode the card is added in its row of the queue instead.
      const added = user.snapMode
        ? page.locator('[data-testid="snap-item"][data-status="added"]').filter({ hasText: card!.name }).first()
        : page.getByText(`Added ${card!.name}`).first();
      // When the scanner isn't sure, the right printing must be on its list.
      const detail = `${card!.set.toUpperCase()} #${card!.collectorNumber}`;
      const option = page.getByRole("button", { name: new RegExp(`${escapeRegExp(detail)}\\b`) }).first();
      const addBy = Date.now() + ADD_TIMEOUT_MS;
      let lastSays = "";
      let picked = false;
      while (Date.now() < addBy && !(await added.isVisible())) {
        if (!user.calibrate && (await focusDone.isVisible())) {
          // The focus step can open a moment after the camera starts.
          mark("focus step offered; skipping it");
          await focusDone.click();
          continue;
        }
        if (user.mayAsk && !picked && (await option.isVisible())) {
          mark(`not sure, asked; picking ${detail}`);
          await option.click();
          await page.getByRole("button", { name: new RegExp(`^Add ${escapeRegExp(card!.name)} to `) }).click();
          picked = true;
          continue;
        }
        if (user.snapMode && !snapSeen && (await snapItems.count()) > 0) {
          snapSeen = true;
          mark(`snapped into the queue (${(await snapItems.first().getAttribute("data-status")) ?? "?"}): ${(await snapSummary.textContent()) ?? ""}`);
        }
        const says = (await page.locator("main").innerText().catch(() => ""))
          .replace(/\s+/g, " ")
          .replace(/(Tune the scorecard|Debug: what the scanner saw).*/, "")
          .slice(-400);
        if (says !== lastSays) mark(`page says: ${says}`);
        lastSays = says;
        await page.waitForTimeout(2000);
      }
      if (user.sleeve) {
        const label = await page.getByTestId("debug-detector").textContent().catch(() => null);
        mark(`detector label in a ${user.sleeve} sleeve: ${label ?? "none"}`);
      }
      await expect(added, "the card was added").toBeVisible({ timeout: 1000 });
      mark(picked ? `added ${card!.name} after picking it` : `added ${card!.name} on its own`);
      // The models have run by now, so their runtime has loaded.
      mark(`ONNX Runtime files: ${[...new Set(ortWasm)].join(", ") || "none seen"}`);
      if (user.iPhone) {
        expect(ortWasm, "an iPhone gets the plain WASM build").toContain("ort-wasm-simd-threaded.wasm");
        expect(ortWasm.filter((f) => f.includes("jsep")), "and not the WebGPU one").toEqual([]);
      }
      const corners = await page
        .getByTestId("debug-corner")
        .allTextContents()
        .catch(() => []);
      if (corners.length) mark(`debug corner labels: ${corners.join(" ")}`);
      if (user.sleeve) {
        const label = page.getByTestId("debug-detector");
        const camera = page.locator("svg").filter({ has: label }).first();
        const sleeveShot = await camera.screenshot({ type: "png" }).catch(() => null);
        if (sleeveShot) console.log(`E2E_IMAGE ${user.sleeve}-sleeve ${user.id} data:image/png;base64,${sleeveShot.toString("base64")}`);
      }
      // With the review list on (it follows the AI scanner flag), the card
      // waits there for Add all instead.
      await expect(page.getByText(/Added this session: 1 card|To add: 1 card/)).toBeVisible();
      if (user.snapMode) {
        // The card stays in view: it's done, so it isn't snapped again.
        await page.waitForTimeout(QUIET_MS);
        await expect(snapItems, "the card left in view isn't snapped twice").toHaveCount(1);
        await expect(snapSummary).toHaveText("1 snapped, 1 added, 0 to check, 0 missed");
        mark(`stayed at one snap for ${QUIET_MS / 1000}s: ${(await snapSummary.textContent()) ?? ""}`);
        // How long working out one snap took in this browser (CPU, no GPU).
        const ms = Number(await snapItems.first().getByTestId("snap-status").getAttribute("data-ms"));
        expect(ms, "the snap says how long it took").toBeGreaterThan(0);
        await expect(page.getByTestId("snap-pace")).toContainText("a card");
        console.log(`E2E_SNAP_MS ${user.id} ${ms}`);
        mark(`one snap took ${(ms / 1000).toFixed(1)} s to work out; pace line: ${(await page.getByTestId("snap-pace").textContent()) ?? ""}`);
        // Metrics for the run, and what it did with the snap, step by step.
        await expect(page.getByTestId("snap-metrics"), "the queue shows the run's metrics").toContainText("added on their own");
        mark(`metrics: ${(await page.getByTestId("snap-metrics").textContent()) ?? ""}`);
        if (user.userView) {
          // Regular users get the scanner and the queue, none of the dev view.
          await expect(snapItems.first().getByTestId("snap-trace"), "no step list for regular users").toHaveCount(0);
          await expect(page.getByTestId("snap-metrics"), "no per-step times for regular users").not.toContainText("Average per card");
          await expect(page.getByTestId("scoring-tuner"), "no scorecard tuner for regular users").toHaveCount(0);
          await expect(page.getByText("Debug: what the scanner saw"), "no debug panel for regular users").toHaveCount(0);
          await expect(page.getByTestId("debug-overlay"), "no corner overlay for regular users").toHaveCount(0);
          await expect(page.getByText(/text sharpness/), "no sharpness numbers for regular users").toHaveCount(0);
          mark("no debug view: no step list, per-step times, tuner, debug panel, overlay or sharpness numbers");
          const userShot = await page.locator("main").screenshot({ type: "png" }).catch(() => null);
          if (userShot) console.log(`E2E_IMAGE user-view ${user.id} data:image/png;base64,${userShot.toString("base64")}`);
        } else {
          const trace = snapItems.first().getByTestId("snap-trace");
          await trace.locator("summary").click();
          await expect(trace.getByTestId("snap-trace-step").last(), "the trace ends with the decision").toContainText("Decision");
          mark(`trace: ${(await trace.getByTestId("snap-trace-step").allTextContents()).join(" | ")}`);
          const queueShot = await snapQueue.screenshot({ type: "png" }).catch(() => null);
          if (queueShot) console.log(`E2E_IMAGE snap-queue ${user.id} data:image/png;base64,${queueShot.toString("base64")}`);
        }
        // And says on the camera why it isn't snapping it again.
        const waitReason = page.getByTestId("scan-wait-reason");
        await expect(waitReason, "says why the card in view isn't snapped").toHaveAttribute("data-reason", "done");
        mark(`camera says: ${(await waitReason.textContent()) ?? ""}`);
        const debugLabel = page.getByTestId("debug-detector");
        if ((await debugLabel.count()) > 0) mark(`debug label: ${(await debugLabel.textContent()) ?? ""}`);
        const camera = page.locator("video").first().locator("xpath=..");
        const cameraShot = await camera.screenshot({ type: "png" }).catch(() => null);
        if (cameraShot) console.log(`E2E_IMAGE snap-camera ${user.id} data:image/png;base64,${cameraShot.toString("base64")}`);
      }
      if (user.deckRun) {
        await expect(page.getByTestId("deck-run-count"), "the run counted the card").toHaveText("1 of 100");
        // The card's details come from scan.runCards (a real query here).
        await expect(page.getByTestId("deck-run-value")).toBeVisible();
        mark(`deck run live: ${(await deckRun.innerText()).replace(/\s+/g, " ")}`);
        await page.getByRole("button", { name: "Finish" }).click();
        await expect(page.getByTestId("deck-run-summary"), "the end screen").toHaveText(/^1 card in \d+:\d\d/);
        await expect(page.getByTestId("deck-run-pips"), "pips from the card's mana cost").toBeVisible({ timeout: 10_000 });
        mark(`deck run end screen: ${(await deckRun.innerText()).replace(/\s+/g, " ")}`);
        const runShot = await deckRun.screenshot({ type: "png" }).catch(() => null);
        if (runShot) console.log(`E2E_IMAGE deck-run ${user.id} data:image/png;base64,${runShot.toString("base64")}`);
        // With the review list on, the card waits there until Add all.
        const review = page.getByRole("region", { name: "Review scans" });
        if (await review.isVisible()) {
          const reviewShot = await review.screenshot({ type: "png" }).catch(() => null);
          if (reviewShot) console.log(`E2E_IMAGE review-list ${user.id} data:image/png;base64,${reviewShot.toString("base64")}`);
          await page.getByTestId("scan-review-add-all").click();
          await expect(page.getByTestId("scan-review-committed"), "Add all put the card in").toHaveText(/Added 1 card/, {
            timeout: 15_000,
          });
          mark("review list: added all");
        }
      }
      if (user.teach) {
        // The card just kept is graded part by part in the tuning panel.
        await page.getByTestId("scoring-tuner").locator("summary").first().click();
        const teach = page.getByTestId("teach-panel");
        await teach.locator("summary").first().click();
        await expect(teach.getByTestId("part-report"), "the report card").toBeVisible();
        await expect(teach.locator('[data-testid^="part-score-"]').first(), "at least one part graded").toBeVisible();
        mark(`teach report: ${(await teach.getByTestId("part-report").innerText()).replace(/\s+/g, " ")}`);
        const reportShot = await teach.screenshot({ type: "png" }).catch(() => null);
        if (reportShot) console.log(`E2E_IMAGE teach-report ${user.id} data:image/png;base64,${reportShot.toString("base64")}`);
        await teach.getByTestId("recent-scans").getByRole("button").first().click();
        await expect(teach.getByTestId("teach-scan"), "the Teach view of the scan").toBeVisible();
        mark(`teach view: ${(await teach.getByTestId("teach-scan").innerText()).replace(/\s+/g, " ")}`);
        const viewShot = await teach.screenshot({ type: "png" }).catch(() => null);
        if (viewShot) console.log(`E2E_IMAGE teach-view ${user.id} data:image/png;base64,${viewShot.toString("base64")}`);
      }
      if (user.calibrate) {
        // Held focus stays held: nothing during the scan asked for autofocus
        // or a new focus point.
        const calls = await page.evaluate(() => (window as unknown as { __focusCalls: string[] }).__focusCalls);
        expect(
          calls.filter((call) => /continuous|single-shot|pointsOfInterest/.test(call)),
          "focus stays held while scanning",
        ).toEqual([]);
        mark(`focus calls while scanning: ${calls.length ? calls.join(" ") : "none"}`);
        // Next visit: the saved focus is set before scanning, no step.
        await page.reload();
        await page.waitForFunction(() => {
          const video = document.querySelector("video");
          return !!video && video.videoWidth > 0;
        });
        const afterReload = await page.evaluate(() => ({
          keys: Object.keys(localStorage).filter((key) => key.startsWith("magic-vault:scan:focus:")),
          camera: document.querySelector("video")?.srcObject instanceof MediaStream
            ? (document.querySelector("video")!.srcObject as MediaStream).getVideoTracks()[0]?.label ?? ""
            : "",
        }));
        mark(`after a reload: saved ${afterReload.keys.join(", ")}; camera ${afterReload.camera}`);
        await expect(focusStatus, "the saved focus comes back").toHaveText("held, saved for this camera", {
          timeout: 10_000,
        });
        await expect(focusPanel, "no focus step once it's saved").not.toHaveAttribute("open", "");
        const restored = await page.evaluate(() => (window as unknown as { __focusCalls: string[] }).__focusCalls);
        expect(restored.some((call) => call.includes('"focusMode":"manual"') && call.includes("focusDistance"))).toBe(true);
        mark(`focus calls after a reload: ${restored.join(" ")}`);
      }
      if (user.staysQuiet) {
        // The same card, still wobbling in view, is done: reading it again
        // (and again) is what made the preview tear on a real webcam.
        const reading = page.getByText("Reading the card...");
        const quietUntil = Date.now() + QUIET_MS;
        while (Date.now() < quietUntil) {
          expect(await reading.isVisible(), "the card in hand isn't read again after it's added").toBe(false);
          await page.waitForTimeout(100);
        }
        mark(`stayed quiet for ${QUIET_MS / 1000}s after the add`);
      }
    } finally {
      // textContent reads the debug panel even while it's folded shut.
      const debugTexts = await withTimeout(
        page
          .locator("details:not([data-testid=scoring-tuner])")
          .allTextContents()
          .then((texts) => texts.join("\n").replace(/[ \t]+/g, " ").slice(0, 6000))
          .catch(() => ""),
        5000,
      );
      // Pictures into the log, since the job's artifacts can't always be
      // fetched: the flattened card the scanner read, and the page.
      for (const [label, alt] of [
        ["flat-card", "Flattened card sent to the matcher"],
        ["loose-card", "Wider crop the text reader falls back to"],
        ["frame", "Camera frame the card came from"],
      ] as const) {
        const src = await withTimeout(
          page
            .locator(`img[alt="${alt}"]`)
            .first()
            .getAttribute("src", { timeout: 2000 })
            .catch(() => null),
          5000,
        );
        if (typeof src === "string") console.log(`E2E_IMAGE ${label} ${user.id} ${src}`);
      }
      const shot = await withTimeout(
        page.screenshot({ type: "jpeg", quality: 60 }).catch(() => null),
        10_000,
      );
      if (shot && shot !== "timeout") {
        console.log(`E2E_IMAGE page ${user.id} data:image/jpeg;base64,${shot.toString("base64")}`);
      }
      const debug = debugTexts === "timeout" ? "" : debugTexts;
      annotate("notice", `Scan timeline (${user.label})`, debug ? [...timeline, "", debug] : timeline);
      if (problems.length > 0) annotate("error", `Page problems (${user.label})`, [...new Set(problems)]);
      await browser.close().catch(() => undefined);
    }

    expect([...new Set(problems)], "no console errors or failed requests").toEqual([]);
  });
}
