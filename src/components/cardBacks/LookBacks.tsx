"use client";

import { useId, type ComponentType } from "react";

import { LOOK_BACK, MAGIC_BACK_URL } from "~/utils/theme/cardBacks";
import { THEMES, type ThemeId } from "~/utils/theme/themes";

/*
 * Card backs, one per Late Shift look (Mat, Dec 20 2026): Magic Vault sleeves
 * drawn for each look, and the real Magic back for one of them (LOOK_BACK in
 * src/utils/theme/cardBacks.ts). The sleeves use each look's own colors
 * written out, so a back shows its look whatever look is on (Settings shows
 * all three side by side).
 */

/** Fills its parent; give the parent the card's shape and position: relative. */
const FILL = "absolute inset-0 block overflow-hidden";
const CARD_CORNERS = "rounded-[4.75%/3.5%]";

type BackProps = {
  /** Gently pulses, for a back that's holding a card's place while it loads. */
  animated?: boolean;
};

/** SVG ids must be unique on the page, and many backs show at once. */
function useSvgId() {
  return `cb${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

function Glow({ id, blur }: { id: string; blur: number }) {
  return (
    <filter id={id} x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation={blur} result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  );
}

const pulse = (animated?: boolean) => (animated ? "motion-safe:animate-pulse" : undefined);

/** Open Late: 9 PM, neon. A pink and cyan vault door glowing like a bar sign. */
export function OpenLateSleeve({ animated }: BackProps) {
  const id = useSvgId();
  const spokes = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  return (
    <span
      data-card-back="open-late"
      className={`${FILL} ${CARD_CORNERS}`}
      style={{ background: "radial-gradient(ellipse at 50% 47%, #57043d 0%, #241e45 42%, #0b0820 100%)" }}
    >
      <svg viewBox="0 0 630 880" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <Glow id={`${id}g`} blur={7} />
          <pattern id={`${id}s`} width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <rect width="2" height="26" fill="#2dd0e6" fillOpacity="0.07" />
          </pattern>
        </defs>
        <rect width="630" height="880" fill={`url(#${id}s)`} />
        <rect x="26" y="26" width="578" height="828" rx="30" fill="none" stroke="#ff2bb3" strokeWidth="6" filter={`url(#${id}g)`} />
        <rect x="50" y="50" width="530" height="780" rx="18" fill="none" stroke="#2dd0e6" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="14 10" />
        <text
          x="315"
          y="150"
          textAnchor="middle"
          fontSize="32"
          fontWeight="700"
          letterSpacing="12"
          fill="#c8f7fb"
          stroke="#2dd0e6"
          strokeWidth="1"
          filter={`url(#${id}g)`}
          style={{ fontFamily: "var(--ls-font-chakra-petch), 'Chakra Petch', sans-serif" }}
        >
          OPEN LATE
        </text>
        <g filter={`url(#${id}g)`} className={pulse(animated)}>
          <circle cx="315" cy="410" r="150" fill="#0b0820" fillOpacity="0.55" stroke="#ff2bb3" strokeWidth="9" />
          <circle cx="315" cy="410" r="110" fill="none" stroke="#2dd0e6" strokeWidth="4" />
          {spokes.map((angle) => (
            <line
              key={angle}
              x1={315 + Math.cos(angle) * 34}
              y1={410 + Math.sin(angle) * 34}
              x2={315 + Math.cos(angle) * 92}
              y2={410 + Math.sin(angle) * 92}
              stroke="#2dd0e6"
              strokeWidth="7"
              strokeLinecap="round"
            />
          ))}
          {spokes.map((angle) => (
            <circle
              key={`bolt${angle}`}
              cx={315 + Math.cos(angle + Math.PI / 8) * 131}
              cy={410 + Math.sin(angle + Math.PI / 8) * 131}
              r="6"
              fill="#ff85d8"
            />
          ))}
          <circle cx="315" cy="410" r="24" fill="#ff2bb3" />
        </g>
        <g
          textAnchor="middle"
          fontSize="82"
          fontWeight="700"
          letterSpacing="8"
          fill="#ffd6f3"
          stroke="#ff2bb3"
          strokeWidth="2.5"
          filter={`url(#${id}g)`}
          style={{ fontFamily: "var(--ls-font-chakra-petch), 'Chakra Petch', sans-serif" }}
        >
          <text x="315" y="690">MAGIC</text>
          <text x="315" y="775">VAULT</text>
        </g>
      </svg>
    </span>
  );
}

// Phosphor's vault door in pixels: a ring of 20px cells with spokes, worked out once.
const PIXEL = 20;
const PIXEL_DOOR: Array<[number, number]> = (() => {
  const cells: Array<[number, number]> = [];
  for (let gx = -8; gx <= 8; gx++) {
    for (let gy = -8; gy <= 8; gy++) {
      const d = Math.hypot(gx, gy) * PIXEL;
      const ring = d >= 122 && d <= 158;
      const spoke = (gx === 0 || gy === 0 || Math.abs(gx) === Math.abs(gy)) && d >= 40 && d <= 92;
      const hub = gx === 0 && gy === 0;
      if (ring || spoke || hub) cells.push([gx, gy]);
    }
  }
  return cells;
})();

/** Phosphor: 2 AM, green screen, square corners. A pixel vault door on a CRT. */
export function PhosphorSleeve({ animated }: BackProps) {
  const id = useSvgId();
  const pixelFont = { fontFamily: "var(--ls-font-pixelify-sans), 'Pixelify Sans', monospace" };
  return (
    <span
      data-card-back="phosphor"
      className={`${FILL} rounded-[2%/1.4%]`}
      style={{
        background:
          "repeating-linear-gradient(0deg, rgba(47,217,119,0.08) 0 2px, transparent 2px 6px), radial-gradient(ellipse at 50% 48%, #0e5631 0%, #12201c 45%, #0a1411 100%)",
      }}
    >
      <svg viewBox="0 0 630 880" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <Glow id={`${id}g`} blur={5} />
        </defs>
        <rect x="22" y="22" width="586" height="836" fill="none" stroke="#2fd977" strokeWidth="8" filter={`url(#${id}g)`} />
        <rect x="44" y="44" width="542" height="792" fill="none" stroke="#2fd977" strokeOpacity="0.4" strokeWidth="2" strokeDasharray="8 8" />
        <text x="70" y="104" fontSize="30" fill="#5eec98" style={pixelFont}>
          C:\VAULT&gt;
        </text>
        <g fill="#2fd977" filter={`url(#${id}g)`}>
          {PIXEL_DOOR.map(([gx, gy]) => (
            <rect key={`${gx},${gy}`} x={315 + gx * PIXEL - PIXEL / 2} y={400 + gy * PIXEL - PIXEL / 2} width={PIXEL - 2} height={PIXEL - 2} />
          ))}
        </g>
        <text x="315" y="660" textAnchor="middle" fontSize="74" fill="#c9fddc" filter={`url(#${id}g)`} style={pixelFont}>
          MAGIC VAULT
        </text>
        <text x="150" y="752" fontSize="34" fill="#2fd977" style={pixelFont}>
          &gt; LOADING
        </text>
        <rect x="372" y="724" width="20" height="32" fill="#2fd977" className={pulse(animated)} />
        <text x="560" y="812" textAnchor="end" fontSize="24" fill="#ff5c96" style={pixelFont}>
          PHOSPHOR v2.00
        </text>
      </svg>
    </span>
  );
}

/** Lamplight: 5 AM, warm lamps, quiet rain. A lamp over a brass keyhole. */
export function LamplightSleeve({ animated }: BackProps) {
  const id = useSvgId();
  return (
    <span
      data-card-back="lamplight"
      className={`${FILL} ${CARD_CORNERS}`}
      style={{
        background:
          "radial-gradient(circle at 50% 24%, rgba(241,187,98,0.5) 0%, rgba(204,130,38,0.16) 28%, transparent 55%), linear-gradient(180deg, #3a2410 0%, #20161d 55%, #140d12 100%)",
      }}
    >
      <svg viewBox="0 0 630 880" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <Glow id={`${id}g`} blur={10} />
          <pattern id={`${id}r`} width="22" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">
            <line x1="11" y1="0" x2="11" y2="26" stroke="#f7f2f5" strokeOpacity="0.07" strokeWidth="1.5" />
          </pattern>
        </defs>
        <rect width="630" height="880" fill={`url(#${id}r)`} />
        <rect x="30" y="30" width="570" height="820" rx="36" fill="none" stroke="#e69f3c" strokeOpacity="0.85" strokeWidth="3" />
        <rect x="48" y="48" width="534" height="784" rx="26" fill="none" stroke="#e05479" strokeOpacity="0.35" strokeWidth="1.5" />
        <polygon points="250,232 380,232 520,600 110,600" fill="#f1bb62" fillOpacity="0.07" />
        <line x1="315" y1="48" x2="315" y2="160" stroke="#a1879b" strokeWidth="3" />
        <path d="M262 232 L290 160 L340 160 L368 232 Z" fill="#cc8226" stroke="#f1bb62" strokeWidth="2" />
        <circle cx="315" cy="240" r="16" fill="#fbe3b0" filter={`url(#${id}g)`} className={pulse(animated)} />
        <g filter={`url(#${id}g)`}>
          <circle cx="315" cy="450" r="96" fill="#20161d" fillOpacity="0.6" stroke="#e69f3c" strokeWidth="4" />
          <circle cx="315" cy="450" r="80" fill="none" stroke="#e69f3c" strokeOpacity="0.4" strokeWidth="1.5" />
        </g>
        <path d="M315 404 a24 24 0 0 1 14 43.5 L340 506 L290 506 L301 447.5 A24 24 0 0 1 315 404 Z" fill="#e69f3c" />
        <text
          x="315"
          y="680"
          textAnchor="middle"
          fontSize="66"
          fontStyle="italic"
          fontWeight="600"
          fill="#fbf5ef"
          style={{ fontFamily: "var(--ls-font-space-grotesk), 'Space Grotesk', sans-serif" }}
        >
          Magic Vault
        </text>
        <text
          x="315"
          y="740"
          textAnchor="middle"
          fontSize="22"
          letterSpacing="8"
          fill="#f1bb62"
          style={{ fontFamily: "var(--ls-font-manrope), Manrope, sans-serif" }}
        >
          5 AM · LAMPLIGHT
        </text>
      </svg>
    </span>
  );
}

/** The real Magic back, from Scryfall. A dark brown shows if the picture can't load. */
export function MagicBack({ animated }: BackProps) {
  return (
    <span
      data-card-back="magic"
      className={`${FILL} ${CARD_CORNERS}`}
      style={{
        backgroundColor: "#1d1209",
        backgroundImage: `url(${MAGIC_BACK_URL})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {animated ? <span className={`${FILL} bg-white/10 motion-safe:animate-pulse`} /> : null}
    </span>
  );
}

const SLEEVES: Record<ThemeId, ComponentType<BackProps>> = {
  "open-late": OpenLateSleeve,
  phosphor: PhosphorSleeve,
  lamplight: LamplightSleeve,
};

/** One look's back: its sleeve, or the real Magic back if it's the look that gets it. */
export function LookBack({ look, animated }: BackProps & { look: ThemeId }) {
  if (LOOK_BACK[look] === "magic") return <MagicBack animated={animated} />;
  const Sleeve = SLEEVES[look];
  return <Sleeve animated={animated} />;
}

/**
 * The back for whatever look is on. All three are in the page and CSS shows
 * the one that matches <html data-theme> (globals.css), so switching looks
 * swaps the backs with no re-render, and the server and browser agree.
 */
export function CurrentLookBack({ animated, className = "" }: BackProps & { className?: string }) {
  return (
    <span aria-hidden="true" className={`${FILL} ${className}`}>
      {THEMES.map((theme) => (
        // No display class here: globals.css shows only the matching one.
        <span key={theme.id} className={`card-back-look card-back-look-${theme.id} absolute inset-0 overflow-hidden`}>
          <LookBack look={theme.id} animated={animated} />
        </span>
      ))}
    </span>
  );
}
