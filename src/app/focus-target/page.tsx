import { type Metadata } from "next";

import { mutedText } from "~/components/home/styles";
import {
  GRID_MODULE_MM,
  GRID_MODULES,
  TARGET_BORDER_MM,
  TARGET_HEIGHT_MM,
  TARGET_WIDTH_MM,
  targetGrid,
} from "~/utils/scan/focusTarget";

export const metadata: Metadata = {
  title: "Focus target | Magic Vault",
  description: "A card-sized target to print and set your scanning camera's focus with.",
};

const GRID_SIZE = GRID_MODULES * GRID_MODULE_MM;
const GRID_LEFT = (TARGET_WIDTH_MM - GRID_SIZE) / 2;
const GRID_TOP = 16;

/** Card-sized, at real size when printed at 100%. Black on white whatever the theme. */
function Target() {
  const grid = targetGrid();
  return (
    <svg
      viewBox={`0 0 ${TARGET_WIDTH_MM} ${TARGET_HEIGHT_MM}`}
      width={`${TARGET_WIDTH_MM}mm`}
      height={`${TARGET_HEIGHT_MM}mm`}
      role="img"
      aria-label="Focus target"
      data-testid="focus-target"
      style={{ maxWidth: "100%", height: "auto" }}
    >
      <rect width={TARGET_WIDTH_MM} height={TARGET_HEIGHT_MM} rx={3} fill="#000" />
      <rect
        x={TARGET_BORDER_MM}
        y={TARGET_BORDER_MM}
        width={TARGET_WIDTH_MM - 2 * TARGET_BORDER_MM}
        height={TARGET_HEIGHT_MM - 2 * TARGET_BORDER_MM}
        fill="#fff"
      />
      {/* Where a card's name is: the meter reads this band. */}
      <text x={6} y={8.6} fontFamily="Georgia, serif" fontWeight="bold" fontSize={4} fill="#000">
        Focus Target
      </text>
      <text x={57} y={8.6} textAnchor="end" fontFamily="Georgia, serif" fontSize={3} fill="#000">
        1UU
      </text>
      <rect x={6} y={11} width={51} height={0.3} fill="#000" />
      <g data-testid="focus-target-grid">
        {grid.flatMap((row, r) =>
          row.map((dark, c) =>
            dark ? (
              <rect
                key={`${r}-${c}`}
                x={GRID_LEFT + c * GRID_MODULE_MM}
                y={GRID_TOP + r * GRID_MODULE_MM}
                width={GRID_MODULE_MM}
                height={GRID_MODULE_MM}
                fill="#000"
              />
            ) : null,
          ),
        )}
      </g>
      <text x={31.5} y={74.5} textAnchor="middle" fontFamily="Georgia, serif" fontSize={2.6} fill="#000">
        Hold still. Sharp edges, sharp scans.
      </text>
      {/* Where a card's collector line is: the meter reads this band too. */}
      <text x={6} y={81.2} fontFamily="Arial, sans-serif" fontSize={1.8} fill="#000">
        001/001 R
      </text>
      <text x={6} y={83.6} fontFamily="Arial, sans-serif" fontSize={1.8} fill="#000">
        MVF &#8226; EN focus target
      </text>
      <text x={57} y={83.6} textAnchor="end" fontFamily="Arial, sans-serif" fontSize={1.5} fill="#000">
        Magic Vault
      </text>
    </svg>
  );
}

export default function FocusTarget() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 p-4">
      <h1 className="text-2xl font-bold print:hidden">Focus target</h1>
      <div className={`flex flex-col gap-2 text-sm ${mutedText} print:hidden`}>
        <p>
          Print this page at 100% scale (no &quot;fit to page&quot;) and it comes out the size of a card. Or show
          it on a phone at full brightness.
        </p>
        <p>
          Lay it where your cards go, open Focus on the scan page and press Find best focus. The square pattern
          and the small print top and bottom are what it measures.
        </p>
      </div>
      <div className="rounded bg-white p-2">
        <Target />
      </div>
    </div>
  );
}
