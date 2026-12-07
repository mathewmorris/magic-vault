/**
 * One line on why a scan didn't land, for the server logs (scan.reportMiss):
 * how long each step took, what the text reader read, and the best few
 * candidates with their scores. Says nothing about who scanned.
 */

import type { RecognitionResult } from "./fuse";
import type { CardOcrResult } from "./ocr";

export type MissTimings = Partial<Record<string, { ms: number; calls: number }>>;

export type MissInput = {
  /** "missed": no card or no candidates. "unsure": candidates, none sure. */
  outcome: "missed" | "unsure";
  /** Snap, auto (hands-free) or manual. */
  mode: string;
  /** No card pictures indexed on the server, so it read text only. */
  textOnly: boolean;
  foundCard: boolean;
  timings: MissTimings;
  ocr: CardOcrResult | null;
  result: RecognitionResult | null;
  /** How many looks it took on this card, when it retried. */
  attempts?: number;
};

const quote = (text: string | null | undefined, max = 60) =>
  text ? JSON.stringify(text.replace(/\s+/g, " ").trim().slice(0, max)) : "-";

export function missSummary(input: MissInput): string {
  const parts: string[] = [input.outcome, input.mode, input.textOnly ? "text only" : "with pictures"];
  if (input.attempts) parts.push(`${input.attempts} looks`);
  parts.push(input.foundCard ? "card found" : "no card found");
  const total = Object.values(input.timings).reduce((sum, step) => sum + (step?.ms ?? 0), 0);
  const steps = Object.entries(input.timings)
    .filter((entry): entry is [string, { ms: number; calls: number }] => !!entry[1])
    .map(([name, step]) => `${name} ${Math.round(step.ms)}ms${step.calls > 1 ? ` x${step.calls}` : ""}`);
  parts.push(`took ${Math.round(total)}ms (${steps.join(", ") || "no steps"})`);
  const ocr = input.ocr;
  parts.push(
    ocr
      ? `read name ${quote(ocr.name)} (raw ${quote(ocr.rawTitle)}), set ${quote(ocr.collector?.setCode)}, number ${quote(
          ocr.collector?.collectorNumber ?? ocr.bottom?.collectorNumber,
        )} (raw ${quote(ocr.rawCollector)})`
      : "text reader read nothing",
  );
  const top = (input.result?.candidates ?? []).slice(0, 3).map((c) => {
    const similarity = c.similarity === null ? "" : ` art ${c.similarity.toFixed(2)}`;
    return `${c.card.name} ${c.card.set} #${c.card.collector_number} score ${c.score.toFixed(2)}${similarity}`;
  });
  if (input.result?.cardSure) parts.push(`knew the card ${input.result.cardSure.name}, not the printing`);
  parts.push(top.length ? `best: ${top.join(" | ")}` : "no candidates");
  return parts.join("; ");
}
