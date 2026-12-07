import { useEffect, useState } from "react";

import Button from "~/components/Button";
import { clearScanLog, readScanLog, scanLogCounts } from "~/utils/recognition/scanLog";
import TeachPanel from "./TeachPanel";
import { DEFAULT_KNOBS, knobs, setKnobs, type KnobName, type KnobOverrides } from "~/utils/recognition/scoringConfig";

/** This tab's knob changes. sessionStorage, so they end when the tab closes and never reach anyone else. */
export const KNOBS_KEY = "magic-vault:scan:knobs";

/** The knobs in plain words, grouped like scoringConfig.ts. */
const GROUPS: { title: string; knobs: [KnobName, string][] }[] = [
  {
    title: "When it adds on its own",
    knobs: [
      ["CONFIDENT_MARGIN", "Lead over the next card it needs"],
      ["CONFIDENT_SIGNALS", "Cues that must agree (of image, name, number, year)"],
      ["IMAGE_ALONE_SIMILARITY", "Picture alone is enough at"],
      ["NAME_ALONE_SCORE", "Name alone is enough at (one printing only)"],
      ["NAME_CARD_SURE", "Name first: sure of the card at"],
      ["NAME_FIND", "Name first: a name this close finds the card"],
      ["NAME_PICK_LEAD", "Name first: next closest name must trail by"],
    ],
  },
  {
    title: "Deck run: guess or no idea (after 3 looks)",
    knobs: [
      ["GUESS_MIN_SCORE", "Score a good guess needs"],
      ["GUESS_MARGIN", "Lead over the next card a guess needs"],
      ["GUESS_SIGNALS", "Cues that must agree with a guess"],
      ["NO_IDEA_SCORE", "Under this score it has no idea"],
    ],
  },
  {
    title: "Finding the card",
    knobs: [
      ["DETECT_MIN_SCORE", "How sure of the outline before it locks"],
      ["CARD_MIN_CORNER_ANGLE", "Sharpest corner it allows (degrees, 90 is square)"],
      ["CARD_MIN_SIDE_BALANCE", "Each side vs the side across from it"],
      ["CARD_MIN_DETAIL", "Detail inside it needs to be a card (blank paper is about 2, cards 20+)"],
      ["SQUARE_CARD_PREFERENCE", "How readily it squares the outline into a card rectangle (lower, more often)"],
    ],
  },
  {
    title: "Sharp enough to read",
    knobs: [["TEXT_SHARPNESS_MIN", "Text sharpness it needs (a sharp webcam picture is about 300+)"]],
  },
  {
    title: "When a cue counts",
    knobs: [
      ["SIGNAL_AGREES", "Agrees at or above"],
      ["SIGNAL_CONTRADICTS", "Contradicts at or below"],
      ["SIGNAL_QUALITY", "Read well enough at"],
    ],
  },
  {
    title: "Picture",
    knobs: [
      ["IMAGE_ZERO", "Similarity that means nothing"],
      ["CONFIDENT_SIMILARITY", "Similarity that agrees"],
      ["IMAGE_BORROWED_QUALITY", "Trust in a reprint's picture"],
      ["PRINTING_ONLY_SIMILARITY", "Start score, found by set and number"],
      ["NAMED_ONLY_SIMILARITY", "Start score, found by name"],
    ],
  },
  {
    title: "Name",
    knobs: [
      ["NAME_WEIGHT", "Points for a perfect name"],
      ["NAME_FLOOR", "Name similarity that adds nothing"],
      ["NAME_AGREES", "Name similarity that counts as read"],
      ["NAME_EXTRA_WORDS", "Name read with noise past it, counts at"],
      ["NAME_DEFAULT_QUALITY", "Trust in the name read"],
    ],
  },
  {
    title: "Set and number",
    knobs: [
      ["EXACT_PRINTING_BONUS", "Points for set and number"],
      ["SET_BONUS", "Points for the set alone"],
      ["NUMBER_ONLY_BONUS", "Points for the number alone (older cards)"],
      ["LANG_BONUS", "Points for the language"],
      ["COLLECTOR_QUALITY_FULL", "Trust, set and number"],
      ["COLLECTOR_QUALITY_SET", "Trust, set alone"],
      ["COLLECTOR_QUALITY_UNVERIFIED", "Trust, set nothing confirms"],
      ["NUMBER_ONLY_QUALITY", "Trust, number alone"],
      ["COLLECTOR_SET_AGREEMENT", "Agreement, set alone"],
      ["NUMBER_ONLY_AGREEMENT", "Agreement, number alone"],
      ["COLLECTOR_NUMBER_MISMATCH_AGREEMENT", "Agreement, set right but number wrong"],
      ["COLLECTOR_CONTRADICTION", "Agreement, wrong set"],
    ],
  },
  {
    title: "Copyright year (older cards)",
    knobs: [
      ["YEAR_BONUS", "Points when it fits"],
      ["YEAR_AGREEMENT", "Agreement when it fits"],
      ["YEAR_QUALITY", "Trust when it fits"],
      ["YEAR_PENALTY", "Points off when it doesn't"],
      ["YEAR_MISMATCH_AGREEMENT", "Agreement when it doesn't"],
      ["YEAR_MISMATCH_QUALITY", "Trust when it doesn't"],
      ["OLD_PRINTING_BONUS", "Points when number, year and name all fit"],
    ],
  },
  {
    title: "Type line and frame era",
    knobs: [
      ["TYPE_BONUS", "Type line points"],
      ["TYPE_PENALTY", "Type line points off"],
      ["TYPE_QUALITY", "Trust in the type line"],
      ["FRAME_BONUS", "Frame era points"],
      ["FRAME_PENALTY", "Frame era points off"],
      ["FRAME_QUALITY", "Trust, frame known"],
      ["FRAME_INFERRED_QUALITY", "Trust, frame guessed from the date"],
    ],
  },
  {
    title: "Set symbol",
    knobs: [
      ["SYMBOL_MATCH", "Overlap that counts as a fit (0 to 1)"],
      ["SYMBOL_MARGIN", "How much better than the next set"],
      ["SYMBOL_BONUS", "Points when the set fits"],
      ["SYMBOL_PENALTY", "Points off when another set fits better"],
      ["SYMBOL_BLOCKY_FILL", "Fill where trust starts to drop (a blob, not a shape)"],
      ["SYMBOL_SOLID_FILL", "Fill where the shape isn't trusted at all"],
    ],
  },
  {
    title: "Rarity, border, foil",
    knobs: [
      ["RARITY_BONUS", "Rarity points"],
      ["RARITY_PENALTY", "Rarity points off"],
      ["RARITY_LETTER_QUALITY", "Trust in the rarity letter"],
      ["RARITY_NEAR_MISS", "Agreement, rarity one step off"],
      ["BORDER_BONUS", "Border points"],
      ["BORDER_PENALTY", "Border points off"],
      ["FOIL_BONUS", "Foil mark points"],
      ["FOIL_PENALTY", "Foil mark points off"],
      ["FOIL_MARK_QUALITY", "Trust in the foil mark"],
      ["FOIL_ALLOWED_AGREEMENT", "Agreement, finish allowed"],
    ],
  },
];

function readOverrides(): KnobOverrides {
  try {
    const raw = window.sessionStorage.getItem(KNOBS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as KnobOverrides) : {};
  } catch {
    return {};
  }
}

function saveOverrides(overrides: KnobOverrides) {
  try {
    if (Object.keys(overrides).length === 0) window.sessionStorage.removeItem(KNOBS_KEY);
    else window.sessionStorage.setItem(KNOBS_KEY, JSON.stringify(overrides));
  } catch {
    // Blocked storage: the change still holds until the page reloads.
  }
}

/** Apply this tab's saved changes. Call once when the scanner mounts. */
export function loadSessionKnobs(): KnobOverrides {
  const overrides = readOverrides();
  setKnobs(overrides);
  return overrides;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Change the scoring knobs for this tab only, and download the scans logged
 * on this device for training. See docs/scanner-scoring.md.
 */
export default function ScoringTuner() {
  const [overrides, setOverrides] = useState<KnobOverrides>({});
  const [drafts, setDrafts] = useState<Partial<Record<KnobName, string>>>({});
  const [logCounts, setLogCounts] = useState(() => scanLogCounts([]));
  /** Bumped when the log is cleared, so the teach panel starts over. */
  const [logVersion, setLogVersion] = useState(0);

  useEffect(() => {
    setOverrides(loadSessionKnobs());
    setLogCounts(scanLogCounts(readScanLog()));
  }, []);

  const apply = (next: KnobOverrides) => {
    setKnobs(next);
    saveOverrides(next);
    setOverrides(next);
  };

  const change = (name: KnobName, text: string) => {
    setDrafts((d) => ({ ...d, [name]: text }));
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value)) return;
    const next = { ...overrides };
    if (value === DEFAULT_KNOBS[name]) delete next[name];
    else next[name] = value;
    apply(next);
  };

  const changed = Object.keys(overrides).length;

  return (
    <details className="text-sm text-gray-700 dark:text-gray-300" data-testid="scoring-tuner">
      <summary className="cursor-pointer">
        Tune the scorecard{changed > 0 ? ` (${changed} changed)` : ""}
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <p className="text-gray-600 dark:text-gray-400">
          Changes count from the next scan, for this tab only, and go back to normal when you close it. The debug
          view shows what each cue read and scored. How it all adds up: docs/scanner-scoring.md in the repo.
        </p>
        {GROUPS.map((group) => (
          <fieldset key={group.title} className="flex flex-col gap-1">
            <legend className="font-semibold">{group.title}</legend>
            {group.knobs.map(([name, label]) => {
              const isChanged = name in overrides;
              return (
                <label key={name} className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    step={
                      name === "CONFIDENT_SIGNALS" ||
                      name === "GUESS_SIGNALS" ||
                      name === "CARD_MIN_CORNER_ANGLE" || name === "CARD_MIN_DETAIL"
                        ? 1
                        : name === "TEXT_SHARPNESS_MIN"
                          ? 50
                          : 0.01
                    }
                    value={drafts[name] ?? String(knobs[name])}
                    onChange={(event) => change(name, event.target.value)}
                    onBlur={() => setDrafts((d) => ({ ...d, [name]: undefined }))}
                    className={`w-24 rounded bg-white border border-gray-300 dark:border-transparent dark:bg-gray-800 px-2 py-1 ${isChanged ? "ring-2 ring-pink-500" : ""}`}
                    aria-label={label}
                  />
                  <span>{label}</span>
                  {isChanged && <span className="text-xs text-gray-600 dark:text-gray-400">(normally {DEFAULT_KNOBS[name]})</span>}
                </label>
              );
            })}
          </fieldset>
        ))}
        <div>
          <Button
            type="button"
            onClick={() => {
              setDrafts({});
              apply({});
            }}
            disabled={changed === 0}
          >
            Put them all back
          </Button>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">Training log (this device only)</legend>
          <p className="text-gray-600 dark:text-gray-400" data-testid="scan-log-counts">
            {logCounts.kept} cards kept, {logCounts.picked} picked from the list, {logCounts.corrected} where the
            top card was wrong. The wrong ones teach it the most; about 100 of those is a good start.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                const log = readScanLog();
                setLogCounts(scanLogCounts(log));
                download("magic-vault-scans.json", JSON.stringify(log, null, 1));
              }}
            >
              Download for training
            </Button>
            <Button
              type="button"
              onClick={() => {
                clearScanLog();
                setLogCounts(scanLogCounts([]));
                setLogVersion((v) => v + 1);
              }}
            >
              Clear the log
            </Button>
          </div>
          <TeachPanel key={logVersion} />
        </fieldset>
      </div>
    </details>
  );
}
