/**
 * What the scanner did with one snap, step by step, in plain words: found
 * the card, which way up it was, what it read, what it looked up, how it
 * ranked the guesses, and why it added it or didn't. Shown under each snap
 * (SnapQueue) so a miss can be traced to the step that went wrong.
 *
 * Built from the pieces of a RecognitionOutcome that outlive the frames, so
 * the trace is small enough to keep on every item.
 */

import type { ScanMatchResult } from "~/server/api/routers/scan";
import type { RecognitionResult } from "~/utils/recognition/fuse";
import type { Detection } from "~/utils/recognition/browser/detector";
import type { StepName, StepTimings } from "~/utils/recognition/browser/useCardRecognizer";
import type { Orientation } from "~/utils/recognition/geometry";
import type { CardOcrResult } from "~/utils/recognition/ocr";
import type { SetSymbolRead } from "~/utils/recognition/setSymbol";
import type { UprightRead } from "~/utils/recognition/upright";

export type TraceStep = {
  /** Short name of the step: "Found the card", "Read the text"... */
  step: string;
  /** What it saw or decided, in a sentence or two. */
  detail: string;
  /** How it went: fine, worth a look, or where it fell down. */
  tone: "ok" | "warn" | "bad";
  /** Time spent on it, when measured. */
  ms?: number;
};

export type TraceInput = {
  detection: Detection | null;
  frames: number;
  textSharpness: number | null;
  upright: UprightRead | null;
  orientation: Orientation | null;
  orientationsTried: Orientation[];
  ocr: CardOcrResult | null;
  server: ScanMatchResult | null;
  result: RecognitionResult | null;
  setSymbol: SetSymbolRead | null;
  timings: StepTimings;
  /** What became of it. */
  outcome: "added" | "unsure" | "missed";
  /** The score a top guess needs to be added on its own. */
  sureAt: number;
  /** Added only on a tap: the picture was soft. */
  soft?: boolean;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const msOf = (timings: StepTimings, ...steps: StepName[]) => {
  const total = steps.reduce((sum, step) => sum + (timings[step]?.ms ?? 0), 0);
  return total > 0 ? Math.round(total) : undefined;
};

function foundStep(input: TraceInput): TraceStep {
  const d = input.detection;
  if (!d) return { step: "Found the card", detail: "No card outline in the picture.", tone: "bad", ms: msOf(input.timings, "find") };
  const by = d.source === "guide" ? "the on-screen guide (no outline found)" : `the ${d.source === "pose" ? "corner model" : "edge finder"} (${d.score.toFixed(2)})`;
  const bits = [`Outline from ${by}`];
  if (d.fit !== undefined) bits.push(`card shape ${d.fit.toFixed(2)}`);
  if (d.sleeve) bits.push(`inside a ${d.sleeve} sleeve`);
  if (d.detail !== undefined) bits.push(`detail inside ${Math.round(d.detail)}`);
  bits.push(`${input.frames} frame${input.frames === 1 ? "" : "s"}`);
  if (input.textSharpness !== null) bits.push(`text sharpness ${Math.round(input.textSharpness)}`);
  const tone = d.source === "guide" || (d.fit !== undefined && d.fit < 0.8) || input.soft ? "warn" : "ok";
  return { step: "Found the card", detail: `${bits.join(", ")}.`, tone, ms: msOf(input.timings, "find") };
}

function uprightStep(input: TraceInput): TraceStep {
  const u = input.upright;
  const read = u ? ` (text box side ${pct(Math.max(u.lower, u.upper))} bright, other side ${pct(Math.min(u.lower, u.upper))})` : "";
  let detail: string;
  if (u?.turn === 180) detail = `Looked upside down, so it turned it round before reading${read}.`;
  else if (u?.turn === 0) detail = `Looked right side up${read}.`;
  else detail = "Couldn't tell from the picture (full art, or a card read more than one way), so it tried both.";
  const turnedAgain = input.orientation !== null && input.orientation !== 0;
  if (turnedAgain) detail += ` The text read best turned ${input.orientation}°.`;
  else if (input.orientationsTried.length > 1) detail += ` Also tried it turned (${input.orientationsTried.filter((o) => o !== 0).join("°, ")}°); upright won.`;
  return { step: "Which way up", detail, tone: u?.turn === null || u === null ? "warn" : "ok" };
}

function readStep(input: TraceInput): TraceStep {
  const o = input.ocr;
  const ms = msOf(input.timings, "read");
  if (!o) return { step: "Read the text", detail: "The text reader got nothing.", tone: "bad", ms };
  const bits: string[] = [];
  bits.push(o.name ? `name "${o.name}"` : "no name");
  if (o.typeLine && (o.typeLine.types.length || o.typeLine.subtypes.length))
    bits.push(`type "${o.typeLine.types.join(" ")}${o.typeLine.subtypes.length ? ` — ${o.typeLine.subtypes.join(" ")}` : ""}"`);
  const set = o.collector?.setCode;
  const number = o.collector?.collectorNumber ?? o.bottom?.collectorNumber;
  if (Boolean(set) || Boolean(number)) bits.push(`set ${set ? set.toUpperCase() : "?"} #${number ?? "?"}`);
  if (o.bottom?.year) bits.push(`© ${o.bottom.year}`);
  const tone = o.name ? (set && number ? "ok" : "warn") : "bad";
  return { step: "Read the text", detail: `${bits.join(", ")}.`, tone, ms };
}

function lookupStep(input: TraceInput): TraceStep {
  const s = input.server;
  const ms = msOf(input.timings, "embed", "match", "pictures");
  if (!s) return { step: "Looked it up", detail: "No lookup.", tone: "bad", ms };
  const bits: string[] = [];
  if (s.printing) bits.push(`set and number found ${s.printing.name}`);
  if (s.named?.length) bits.push(`the name found ${s.named.length} printing${s.named.length === 1 ? "" : "s"} of ${s.named[0]!.name}`);
  const top = s.matches[0];
  if (top) bits.push(`closest picture ${top.card.name} (${top.similarity.toFixed(2)})`);
  else bits.push("no picture matches (card pictures not indexed yet, or none close)");
  const tone = Boolean(s.printing) || Boolean(s.named?.length) ? "ok" : top ? "warn" : "bad";
  return { step: "Looked it up", detail: `${bits.join("; ")}.`, tone, ms };
}

function symbolStep(input: TraceInput): TraceStep | null {
  const read = input.setSymbol;
  if (!read) return null;
  const best = Object.entries(read.scores).sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  return {
    step: "Set symbol",
    detail: `Best fit ${best[0].toUpperCase()} (${best[1].toFixed(2)}), read quality ${pct(read.quality)}.`,
    tone: read.quality >= 0.5 ? "ok" : "warn",
    ms: msOf(input.timings, "symbol"),
  };
}

function rankStep(input: TraceInput): TraceStep {
  const candidates = input.result?.candidates ?? [];
  if (candidates.length === 0) return { step: "Ranked guesses", detail: "Nothing to rank.", tone: "bad" };
  const lines = candidates.slice(0, 3).map((c) => {
    const set = (c.card as { set?: string | null }).set;
    const number = (c.card as { collector_number?: string | null }).collector_number;
    const where = set ? ` (${set.toUpperCase()}${number ? ` #${number}` : ""})` : "";
    return `${c.card.name}${where} ${c.score.toFixed(2)}${c.reasons.length ? `: ${c.reasons.slice(0, 3).join(", ")}` : ""}`;
  });
  return { step: "Ranked guesses", detail: lines.join(" · "), tone: input.result?.confident ? "ok" : "warn" };
}

function decisionStep(input: TraceInput): TraceStep {
  const top = input.result?.candidates[0];
  if (input.outcome === "added") {
    return {
      step: "Decision",
      detail: top ? `Added ${top.card.name}: score ${top.score.toFixed(2)}, needs ${input.sureAt.toFixed(2)}.` : "Added.",
      tone: "ok",
    };
  }
  if (input.outcome === "missed" || !top) {
    const why = !input.detection
      ? "no card was found"
      : !input.ocr?.name && !input.server?.matches.length
        ? "nothing was read and no picture matched"
        : "nothing came close enough";
    return { step: "Decision", detail: `Couldn't make it out: ${why}.`, tone: "bad" };
  }
  const why: string[] = [];
  if (input.soft) why.push("the picture was soft, so it waits for a tap");
  if (!input.result?.confident) why.push("the top guesses are too close together or the cues disagree");
  if (top.score < input.sureAt) why.push(`top score ${top.score.toFixed(2)} is under ${input.sureAt.toFixed(2)}`);
  return { step: "Decision", detail: `Not sure, so you pick: ${why.join("; ") || "below the line"}.`, tone: "warn" };
}

export function buildSnapTrace(input: TraceInput): TraceStep[] {
  const steps: (TraceStep | null)[] = [foundStep(input)];
  if (input.detection) steps.push(uprightStep(input), readStep(input), lookupStep(input), symbolStep(input), rankStep(input));
  steps.push(decisionStep(input));
  return steps.filter((s): s is TraceStep => s !== null);
}
