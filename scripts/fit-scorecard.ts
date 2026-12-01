/**
 * Learn the scanner's cue weights from scans you logged.
 *
 *   1. On /scan (debug view on), scan cards and keep them. Pick the right one
 *      from the list when the scanner's top card is wrong.
 *   2. Open "Tune the scorecard" and press "Download for training".
 *   3. npm run scan:fit -- ~/Downloads/magic-vault-scans.json
 *
 * Nothing leaves your machine. docs/scanner-scoring.md explains the output.
 */
import { readFileSync } from "node:fs";

import { FIT_FEATURES, fitScorecard } from "../src/utils/recognition/fitScorecard";
import type { ScanLogEntry } from "../src/utils/recognition/scanLog";
import { PART_LABELS, weakestPart } from "../src/utils/recognition/teach";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run scan:fit -- <magic-vault-scans.json>");
  process.exit(1);
}

const entries = JSON.parse(readFileSync(file, "utf8")) as ScanLogEntry[];
const fit = fitScorecard(entries);
const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "-");

console.log(`${entries.length} scans logged, ${fit.scans} usable (kept, not undone, more than one candidate).`);

// Part by part: each kept card says what every part should have read.
const checked = fit.perPart.filter((p) => p.right + p.wrong + p.unread + p.unknown > 0);
if (checked.length > 0) {
  console.log("");
  console.log("How often each part read right (the card you kept is the answer):");
  for (const p of checked) {
    const read = p.right + p.wrong;
    console.log(
      `  ${PART_LABELS[p.part].padEnd(17)} ${String(p.right).padStart(4)} of ${String(read).padEnd(4)} right` +
        `  (${pct(p.right, read)}, ${p.unread} not read${p.unknown ? `, ${p.unknown} can't check` : ""})`,
    );
  }
  const weakest = weakestPart(fit.perPart);
  if (weakest) console.log(`Teach this next: ${PART_LABELS[weakest.part].toLowerCase()}.`);
}

if (fit.scans === 0) process.exit(0);
console.log(`The scanner's own top card was right ${pct(fit.scorecardRight, fit.scans)} of the time.`);
console.log(`With the fitted weights it would be ${pct(fit.fittedRight, fit.scans)} (same scans, so a bit optimistic).`);
console.log("");
console.log("What each cue is worth (the sizes against each other matter, not the raw numbers):");
const image = fit.weights.image;
for (const feature of FIT_FEATURES) {
  const w = fit.weights[feature];
  const relative = Math.abs(image) > 0.01 ? `  (${(w / image).toFixed(2)} x the picture)` : "";
  console.log(`  ${feature.padEnd(10)} ${w.toFixed(2)}${relative}`);
}
console.log("");
console.log("A cue near 0 isn't helping pick the printing; a negative one is pointing the wrong way.");
console.log("To turn one into a knob, use its size against the picture's: the scorecard counts the picture's");
console.log("similarity 1 for 1, so a cue at 0.2 x the picture is worth about 0.2 points (NAME_WEIGHT, YEAR_BONUS...).");
console.log("");
console.log("Each cue on its own, on just the scans where it told the candidates apart");
console.log("(a handful of these is already a hint, no need to wait for 100):");
for (const cue of fit.perCue) {
  if (cue.scans === 0) continue;
  console.log(
    `  ${cue.feature.padEnd(10)} ${String(cue.scans).padStart(4)} scans: pointed at the kept card ${cue.pointedRight},` +
      ` tied ${cue.tied}, pointed elsewhere ${cue.pointedWrong}; weight alone ${cue.weight.toFixed(2)}`,
  );
}
console.log("");
console.log("How sure the fitted weights were, against how often they were right:");
for (const band of fit.calibration) {
  console.log(
    `  ${band.from.toFixed(2)}-${band.to.toFixed(2)}: ${band.scans} scans, right ${pct(band.right, band.scans)}`,
  );
}
console.log("Add on its own only in bands that are right almost every time (say 98%).");
if (fit.scans < 100) console.log(`\nOnly ${fit.scans} usable scans: treat these as a first hint, not settled.`);
