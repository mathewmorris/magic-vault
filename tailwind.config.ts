import { createRequire } from "node:module";
import path from "node:path";

import { type Config } from "tailwindcss";

import { isFeatureEnabled } from "./src/utils/featureFlags";

/*
 * With the themes flag on, colors, corners and fonts come from the Late Shift
 * token package. Its legacy preset points gray, pink and purple at the active
 * theme and flips them in light mode, so dark mode here is just the "dark"
 * class the layout always puts on <html>. With the flag off, this is the
 * classic config: fixed colors, dark mode from the system setting.
 */
const themesOn = isFeatureEnabled("themes");

// The preset is a CommonJS file inside an ESM package. Imported through
// Tailwind's config loader, the Vercel build ended up without its colors: the
// looks fell back to stock gray, pink and purple, and light mode kept dark
// backgrounds. Loading it with Node's own require fixed that. The brightness
// checks in e2e/look-check.spec.ts and tailwindPreset.test.ts guard it.
const nodeRequire = createRequire(path.join(process.cwd(), "tailwind.config.ts"));
const legacyPreset = nodeRequire("@mathewmorris/late-shift/tailwind-preset-legacy") as Config;

const classicColors = {
  pink: {
    '100': '#fcd4e6',  // Lightest pink
    '200': '#fca9cd',
    '300': '#fc7eb4',
    '400': '#fb559b',
    '500': '#fa0aa9',  // Mid pink
    '600': '#d70996',
    '700': '#b40882',
    '800': '#910770',
    '900': '#6e0658',
    '950': '#4b0540',  // Darkest pink
  },
  purple: {
    '100': '#a094c8',  // Lightest purple
    '200': '#8477b5',
    '300': '#685aa2',
    '400': '#4c3d8f',
    '500': '#510f8e',  // Mid purple
    '600': '#450e81',
    '700': '#390d74',
    '800': '#2d0c67',
    '900': '#210b5a',
    '950': '#150a4d',  // Darkest purple
  },
};

const themedFonts = {
  sans: ["var(--ls-font-body)"],
  display: ["var(--ls-font-display)"],
  mono: ["var(--ls-font-mono)"],
};

export default {
  // Only with the flag on: an empty presets list would drop Tailwind's defaults.
  ...(themesOn ? { presets: [legacyPreset] } : {}),
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: themesOn ? "class" : "media",
  theme: {
    extend: {
      ...(themesOn ? { fontFamily: themedFonts } : {}),
      dropShadow: {
        glow: themesOn ? 'var(--ls-fx-glow)' : '0 0 4px #fa0aa9'
      },
      keyframes: {
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(0.5rem)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        // The AI scanner's green flash when it locks onto a card.
        'scan-lock': {
          '0%': { opacity: '0' },
          '20%': { opacity: '1' },
          '100%': { opacity: '0' },
        },
        // The magic drawer (issue 207): it slides open, then the cards slide
        // in from its edge, run a touch past their spot and settle.
        'drawer-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        'drawer-side': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'card-deal': {
          '0%': { opacity: '0', transform: 'translate(9rem, 2.5rem) rotate(18deg)' },
          '65%': { opacity: '1', transform: 'translate(-0.4rem, -0.2rem) rotate(-2deg)' },
          '100%': { opacity: '1', transform: 'none' },
        },
      },
      animation: {
        'toast-in': 'toast-in 150ms ease-out',
        'scan-lock': 'scan-lock 700ms ease-out forwards',
        'drawer-up': 'drawer-up 280ms cubic-bezier(0.2, 0.9, 0.3, 1)',
        'drawer-side': 'drawer-side 280ms cubic-bezier(0.2, 0.9, 0.3, 1)',
        'card-deal': 'card-deal 420ms cubic-bezier(0.2, 0.8, 0.3, 1) backwards',
      },
      container: {
        padding: {
          DEFAULT: '1rem',
          sm: '2rem',
          md: '3rem',
          lg: '4rem',
          xl: '5rem',
          '2xl': '6rem',
        },
      },
      ...(themesOn ? {} : { colors: classicColors }),
    },
  },
  plugins: [],
} satisfies Config;
