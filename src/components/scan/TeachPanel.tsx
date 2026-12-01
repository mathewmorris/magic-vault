import { useCallback, useEffect, useState } from "react";

import Button from "~/components/Button";
import { readScanLog, relabelScan, type ScanLogEntry } from "~/utils/recognition/scanLog";
import {
  keptCandidate,
  labelScan,
  PART_LABELS,
  PARTS,
  partReport,
  REPORT_SCANS,
  weakestPart,
  wrongParts,
  type PartScore,
} from "~/utils/recognition/teach";

/** How many recent scans the list shows. */
export const RECENT_SCANS = 20;

function scoreLine(score: PartScore): string {
  const read = score.right + score.wrong;
  const extra = [
    score.unread > 0 ? `${score.unread} not read` : null,
    score.unknown > 0 ? `${score.unknown} can't check` : null,
  ].filter(Boolean);
  return `${score.right} of ${read} right${extra.length ? ` (${extra.join(", ")})` : ""}`;
}

/** Over the last N scans: how often each part read right, and the one to teach next. */
function ReportCard({ entries }: { entries: ScanLogEntry[] }) {
  const [last, setLast] = useState(REPORT_SCANS);
  const report = partReport(entries, last);
  const weakest = weakestPart(report.parts);
  const shown = report.parts.filter((p) => p.right + p.wrong + p.unread + p.unknown > 0);
  return (
    <div className="flex flex-col gap-1" data-testid="part-report">
      <label className="flex flex-wrap items-center gap-2">
        <span>Report card over the last</span>
        <input
          type="number"
          min={1}
          step={10}
          value={last}
          onChange={(event) => {
            const value = Math.round(Number(event.target.value));
            if (Number.isFinite(value) && value > 0) setLast(value);
          }}
          className="w-20 rounded bg-white border border-gray-300 dark:border-transparent dark:bg-gray-800 px-2 py-1"
          aria-label="Scans to grade"
        />
        <span>scans ({report.scans} so far)</span>
      </label>
      {report.scans === 0 ? (
        <p className="text-gray-600 dark:text-gray-400">
          Nothing to grade yet. Keep a few cards with the debug view on and they show up here.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-1">
            {shown.map((score) => {
              const read = score.right + score.wrong;
              const isWeakest = weakest?.part === score.part;
              return (
                <li
                  key={score.part}
                  data-testid={`part-score-${score.part}`}
                  className={`flex flex-wrap items-center gap-2 ${isWeakest ? "font-semibold text-pink-700 dark:text-pink-300" : ""}`}
                >
                  <span className="w-36">{PART_LABELS[score.part]}</span>
                  <span
                    className="relative inline-block h-2 w-24 overflow-hidden rounded bg-gray-200 dark:bg-gray-700"
                    aria-hidden
                  >
                    <span
                      className="absolute inset-y-0 left-0 bg-purple-500"
                      style={{ width: `${read ? (100 * score.right) / read : 0}%` }}
                    />
                  </span>
                  <span>{scoreLine(score)}</span>
                </li>
              );
            })}
          </ul>
          <p data-testid="teach-next">
            {weakest
              ? `Teach this next: ${PART_LABELS[weakest.part].toLowerCase()}. Scan more cards like the ones it misses.`
              : report.parts.some((score) => score.wrong > 0)
                ? `A few parts read wrong. Scan a few more cards so it can tell which one to teach first.`
                : "Every part that was read got it right. Nice."}
          </p>
        </>
      )}
    </div>
  );
}

/** One scan, part by part: what it read next to what it should be. */
function TeachScan({
  entry,
  onRelabel,
  onBack,
}: {
  entry: ScanLogEntry;
  onRelabel: (chosen: string | null) => void;
  onBack: () => void;
}) {
  const kept = keptCandidate(entry);
  const labels = labelScan(entry);
  return (
    <div className="flex flex-col gap-2" data-testid="teach-scan">
      <div>
        <Button type="button" onClick={onBack}>
          Back to the list
        </Button>
      </div>
      <p>
        {entry.notListed
          ? "You said the right card wasn't in its list, so this one doesn't count."
          : kept
            ? `Kept ${kept.name} (${kept.printing.toUpperCase()})${entry.relabelledFrom ? ", fixed by you" : ""}.`
            : "The card kept isn't in its list."}
      </p>
      {labels ? (
        <table className="text-left">
          <thead>
            <tr>
              <th className="pr-3">Part</th>
              <th className="pr-3">It read</th>
              <th>Should be</th>
            </tr>
          </thead>
          <tbody>
            {PARTS.map((part) => {
              const check = labels[part];
              const wrong = check.verdict === "wrong";
              return (
                <tr
                  key={part}
                  data-testid={`teach-part-${part}`}
                  data-verdict={check.verdict}
                  className={wrong ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200" : ""}
                >
                  <td className="pr-3">{PART_LABELS[part]}</td>
                  <td className="pr-3">
                    {check.read ?? <span className="text-gray-500">nothing</span>}
                    {wrong ? " (wrong)" : check.verdict === "right" ? " (right)" : ""}
                  </td>
                  <td>{check.expected ?? <span className="text-gray-500">?</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        !entry.notListed && (
          <p className="text-gray-600 dark:text-gray-400">
            This scan was logged before it kept what each part read, so there&apos;s nothing to show.
          </p>
        )
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="font-semibold">Kept the wrong card? Pick the right one</legend>
        <p className="text-gray-600 dark:text-gray-400">This fixes the training log only, not your collection.</p>
        <div className="flex flex-wrap gap-2">
          {entry.candidates.map((candidate) => {
            const isKept = !entry.notListed && candidate.id === entry.chosen;
            return (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={isKept}
                onClick={() => onRelabel(candidate.id)}
                className={`rounded border px-2 py-1 ${isKept ? "border-pink-500 ring-2 ring-pink-500" : "border-gray-300 dark:border-gray-600"}`}
              >
                {candidate.name} ({candidate.printing.toUpperCase()})
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={entry.notListed === true}
            onClick={() => onRelabel(null)}
            className={`rounded border px-2 py-1 ${entry.notListed ? "border-pink-500 ring-2 ring-pink-500" : "border-gray-300 dark:border-gray-600"}`}
          >
            Not any of these
          </button>
        </div>
      </fieldset>
    </div>
  );
}

/**
 * Teach the scanner part by part (docs/scanner-scoring.md, "Teaching it"):
 * a report card of each part over the last scans, and a look at any recent
 * scan to see which part read wrong and fix the card kept. Reads the log
 * when opened, so it's never in the way of scanning.
 */
export default function TeachPanel() {
  const [entries, setEntries] = useState<ScanLogEntry[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const reload = useCallback(() => setEntries(readScanLog()), []);
  useEffect(reload, [reload]);

  const recent = entries
    .filter((e) => !e.undone && (e.reads !== undefined || e.notListed === true))
    .slice(-RECENT_SCANS)
    .reverse();
  const opened = open ? entries.find((e) => e.at === open) : undefined;

  return (
    <details
      className="flex flex-col gap-2"
      data-testid="teach-panel"
      onToggle={(event) => {
        if ((event.currentTarget as HTMLDetailsElement).open) reload();
      }}
    >
      <summary className="cursor-pointer font-semibold">Teach it, part by part</summary>
      <div className="mt-2 flex flex-col gap-3">
        <p className="text-gray-600 dark:text-gray-400">
          Every card you keep checks each part it read against that card. No extra taps needed.
        </p>
        <ReportCard entries={entries} />
        {opened ? (
          <TeachScan
            entry={opened}
            onBack={() => setOpen(null)}
            onRelabel={(chosen) => setEntries(relabelScan(opened.at, chosen))}
          />
        ) : (
          recent.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="font-semibold">Recent scans</p>
              <ul className="flex flex-col gap-1" data-testid="recent-scans">
                {recent.map((entry) => {
                  const kept = keptCandidate(entry);
                  const wrong = wrongParts(entry);
                  return (
                    <li key={entry.at}>
                      <button
                        type="button"
                        onClick={() => setOpen(entry.at)}
                        className="text-left underline decoration-dotted"
                      >
                        {kept ? `${kept.name} (${kept.printing.toUpperCase()})` : "Unknown card"}
                        {" · "}
                        {entry.notListed
                          ? "not in its list"
                          : wrong.length === 0
                            ? "all good"
                            : `${wrong.map((part) => PART_LABELS[part].toLowerCase()).join(", ")} wrong`}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        )}
      </div>
    </details>
  );
}
