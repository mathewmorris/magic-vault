"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "~/utils/api";
import { isFeatureEnabled } from "~/utils/featureFlags";
import AskJudge, { type AskExchange } from "./AskJudge";
import { captureViewport, SKIP_ATTR } from "./capture";

/**
 * Judge Call: a small button on every page for signed-in users. Opens a short
 * chat (what happened, what you expected), grabs the page, the browser and a
 * screenshot, and files it as a report. Named for calling a judge over at the
 * table.
 */

type Step = "happened" | "expected" | "confirm" | "sent";
type View = "ask" | "call" | "mine";

const PROMPTS: Record<"happened" | "expected", string> = {
  happened: "What happened?",
  expected: "What did you expect to happen?",
};

function viewportLabel() {
  return `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`;
}

function Bubble({ from, children }: { from: "judge" | "you"; children: React.ReactNode }) {
  return (
    <div className={from === "judge" ? "flex justify-start" : "flex justify-end"}>
      <div
        className={
          from === "judge"
            ? "max-w-[85%] rounded-2xl rounded-bl-sm bg-gray-100 px-3 py-2 text-sm text-gray-900 dark:bg-gray-800 dark:text-gray-100"
            : "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-purple-600 px-3 py-2 text-sm text-white"
        }
      >
        {children}
      </div>
    </div>
  );
}

/**
 * filesToGitHub: whether this user's reports become public GitHub issues.
 * Worked out on the server (see githubConfigFor) so the notice under the send
 * button tells the truth on previews and before a token is set.
 */
export default function JudgeCall({ filesToGitHub }: { filesToGitHub: boolean }) {
  // The Ask tab (issue 161). Off, Judge Call is only the report chat.
  const askOn = isFeatureEnabled("judgeAsk");
  const firstView: View = askOn ? "ask" : "call";
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>(firstView);
  const [askLog, setAskLog] = useState<AskExchange[]>([]);
  const [step, setStep] = useState<Step>("happened");
  const [whatHappened, setWhatHappened] = useState("");
  const [expected, setExpected] = useState("");
  const [draft, setDraft] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [includeShot, setIncludeShot] = useState(true);
  const [pageUrl, setPageUrl] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const utils = api.useContext();
  const mine = api.judgeCall.mine.useQuery(undefined, { staleTime: 5 * 60 * 1000 });
  const send = api.judgeCall.send.useMutation({
    onSuccess: () => {
      setStep("sent");
      void utils.judgeCall.mine.invalidate();
    },
  });
  const markSeen = api.judgeCall.markFixedSeen.useMutation({
    onSuccess: () => void utils.judgeCall.mine.invalidate(),
  });
  const unseenFixed = mine.data?.filter((r) => r.fixedUnseen).length ?? 0;

  const reset = useCallback(() => {
    setStep("happened");
    setWhatHappened("");
    setExpected("");
    setDraft("");
    setShot(null);
    setIncludeShot(true);
    send.reset();
  }, [send]);

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  async function openCall() {
    if (open) {
      close();
      return;
    }
    if (step === "sent") reset();
    setView(firstView);
    setPageUrl(window.location.href);
    setOpen(true);
    // The widget is left out of the picture, so it can open right away.
    if (!shot) {
      setShooting(true);
      setShot(await captureViewport());
      setShooting(false);
    }
  }

  useEffect(() => {
    if (open && view === "call" && (step === "happened" || step === "expected")) {
      inputRef.current?.focus();
    }
  }, [open, view, step]);

  // Keep the newest message in view.
  useEffect(() => {
    const chat = chatRef.current;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [open, view, step, whatHappened, expected]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    if (open && view === "mine" && unseenFixed > 0 && !markSeen.isLoading) {
      markSeen.mutate();
    }
    // Only when the list is opened or new fixes arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, view, unseenFixed]);

  // A question that turned out to be a bug: start a report with it filled in.
  function reportFromQuestion(text: string) {
    reset();
    setDraft(text);
    setView("call");
    void captureViewport().then(setShot);
  }

  function answer(skip = false) {
    const text = skip ? "" : draft.trim();
    if (step === "happened") {
      if (!text) return;
      setWhatHappened(text);
      setDraft("");
      setStep("expected");
    } else if (step === "expected") {
      setExpected(text);
      setDraft("");
      setStep("confirm");
    }
  }

  function submit() {
    send.mutate({
      whatHappened,
      expected,
      pageUrl,
      userAgent: navigator.userAgent.slice(0, 1000),
      viewport: viewportLabel(),
      screenshot: includeShot && shot ? shot : undefined,
    });
  }

  return (
    <div {...{ [SKIP_ATTR]: "" }}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => void openCall()}
        aria-expanded={open}
        aria-controls="judge-call-panel"
        aria-label={unseenFixed > 0 ? `Judge Call (${unseenFixed} fixed)` : "Judge Call"}
        title={askOn ? "Card question, or something off? Call a judge." : "Something off? Call a judge."}
        className="fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-full bg-purple-700 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-purple-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-300 dark:hover:drop-shadow-glow"
      >
        <span aria-hidden="true">⚖</span>
        Judge Call
        {unseenFixed > 0 && (
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-green-400" />
        )}
      </button>

      {open && (
        <div
          id="judge-call-panel"
          role="dialog"
          aria-label="Judge Call"
          className={`fixed bottom-16 left-4 z-50 flex max-h-[70vh] w-[calc(100%-2rem)] ${askOn ? "max-w-md" : "max-w-sm"} flex-col rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-950`}
        >
          <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
            <div className="flex gap-3 text-sm font-semibold">
              {askOn && (
                <button
                  type="button"
                  onClick={() => setView("ask")}
                  aria-pressed={view === "ask"}
                  className={view === "ask" ? "text-purple-700 dark:text-purple-300" : "text-gray-500"}
                >
                  Ask
                </button>
              )}
              <button
                type="button"
                onClick={() => setView("call")}
                aria-pressed={view === "call"}
                className={view === "call" ? "text-purple-700 dark:text-purple-300" : "text-gray-500"}
              >
                {askOn ? "Report" : "Call a judge"}
              </button>
              <button
                type="button"
                onClick={() => setView("mine")}
                aria-pressed={view === "mine"}
                className={view === "mine" ? "text-purple-700 dark:text-purple-300" : "text-gray-500"}
              >
                Your calls{unseenFixed > 0 ? ` (${unseenFixed} fixed)` : ""}
              </button>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close Judge Call"
              className="rounded px-2 text-lg leading-none text-gray-500 hover:text-gray-900 dark:hover:text-white"
            >
              ×
            </button>
          </div>

          {view === "ask" ? (
            <AskJudge log={askLog} setLog={setAskLog} onReport={reportFromQuestion} />
          ) : view === "call" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div
                ref={chatRef}
                className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4"
                aria-live="polite"
              >
                <Bubble from="judge">Judge here. {PROMPTS.happened}</Bubble>
                {whatHappened && <Bubble from="you">{whatHappened}</Bubble>}
                {step !== "happened" && <Bubble from="judge">{PROMPTS.expected}</Bubble>}
                {(step === "confirm" || step === "sent") && (
                  <Bubble from="you">{expected || "(skipped)"}</Bubble>
                )}
                {step === "confirm" && (
                  <Bubble from="judge">
                    Got it. I&apos;ll send this with the page you&apos;re on and your browser.
                  </Bubble>
                )}
                {step === "sent" && (
                  <Bubble from="judge">
                    Thanks, the call is in.{" "}
                    {send.data?.issueUrl ? (
                      <a
                        href={send.data.issueUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        Report #{send.data.issueNumber}
                      </a>
                    ) : (
                      "It's saved for review."
                    )}{" "}
                    You&apos;ll see it under Your calls when it&apos;s fixed.
                  </Bubble>
                )}
              </div>

              {(step === "happened" || step === "expected") && (
                <form
                  className="flex flex-col gap-2 border-t border-gray-200 p-3 dark:border-gray-800"
                  onSubmit={(e) => {
                    e.preventDefault();
                    answer();
                  }}
                >
                  <label htmlFor="judge-call-input" className="sr-only">
                    {PROMPTS[step]}
                  </label>
                  <textarea
                    id="judge-call-input"
                    ref={inputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        answer();
                      }
                    }}
                    maxLength={2000}
                    rows={2}
                    placeholder={step === "happened" ? "The scan button did nothing..." : "It should have..."}
                    className="w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                  <div className="flex justify-end gap-2">
                    {step === "expected" && (
                      <button
                        type="button"
                        onClick={() => answer(true)}
                        className="rounded-full px-3 py-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                      >
                        Skip
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={step === "happened" && !draft.trim()}
                      className="rounded-full bg-purple-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-purple-600 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </form>
              )}

              {step === "confirm" && (
                <div className="flex flex-col gap-3 border-t border-gray-200 p-3 text-sm dark:border-gray-800">
                  {shooting ? (
                    <p className="text-gray-500">Taking a screenshot...</p>
                  ) : shot ? (
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={includeShot}
                        onChange={(e) => setIncludeShot(e.target.checked)}
                        className="mt-1"
                      />
                      <span className="flex flex-col gap-2">
                        Include a screenshot of this page
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={shot}
                          alt="Screenshot that goes with the report"
                          className={`h-28 w-auto max-w-full self-start object-contain rounded border border-gray-200 dark:border-gray-700 ${includeShot ? "" : "opacity-40"}`}
                        />
                      </span>
                    </label>
                  ) : (
                    <p className="text-gray-500">No screenshot this time. The rest still goes.</p>
                  )}
                  <p className="text-xs text-gray-500">
                    {filesToGitHub
                      ? "Reports go up as public GitHub issues. Your email never goes in."
                      : "Reports stay in Magic Vault for now. Nothing goes to GitHub."}
                  </p>
                  {send.error && (
                    <p role="alert" className="text-red-600 dark:text-red-400">
                      {send.error.data?.code === "TOO_MANY_REQUESTS"
                        ? send.error.message
                        : "That didn't go through. Try again in a moment."}
                    </p>
                  )}
                  <div className="flex justify-between gap-2">
                    <button
                      type="button"
                      onClick={reset}
                      className="rounded-full px-3 py-1.5 font-semibold text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                    >
                      Start over
                    </button>
                    <button
                      type="button"
                      onClick={submit}
                      disabled={send.isLoading || shooting}
                      className="rounded-full bg-purple-700 px-4 py-1.5 font-semibold text-white hover:bg-purple-600 disabled:opacity-50"
                    >
                      {send.isLoading ? "Sending..." : "Call the judge"}
                    </button>
                  </div>
                </div>
              )}

              {step === "sent" && (
                <div className="flex justify-end border-t border-gray-200 p-3 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => {
                      reset();
                      void captureViewport().then(setShot);
                    }}
                    className="rounded-full px-3 py-1.5 text-sm font-semibold text-purple-700 hover:underline dark:text-purple-300"
                  >
                    Make another call
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
              {mine.isLoading ? (
                <p className="text-gray-500">Loading your calls...</p>
              ) : !mine.data?.length ? (
                <p className="text-gray-500">No calls yet. If something looks off, call a judge.</p>
              ) : (
                <ul className="flex flex-col gap-3" aria-label="Your Judge Calls">
                  {mine.data.map((r) => (
                    <li key={r.id} className="flex flex-col gap-1 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-gray-500">
                          {new Date(r.createdAt).toLocaleDateString()}
                          {r.issueNumber ? ` · #${r.issueNumber}` : ""}
                        </span>
                        <span
                          className={
                            r.status === "fixed"
                              ? "rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900 dark:text-green-200"
                              : r.status === "closed"
                                ? "rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                                : "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-200"
                          }
                        >
                          {r.status === "fixed" ? "Fixed" : r.status === "closed" ? "Closed" : "Open"}
                        </span>
                      </div>
                      <p className="break-words">{r.whatHappened}</p>
                      {r.issueUrl && (
                        <a
                          href={r.issueUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-purple-700 underline dark:text-purple-300"
                        >
                          See the issue
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
