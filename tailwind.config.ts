import { type Config } from "tailwindcss";

import { isFeatureEnabled } from "./src/utils/featureFlags";

/*
 * With the themes flag on, colors, fonts and corners come from CSS variables
 * that each look sets in globals.css under [data-theme="..."], and dark mode
 * follows the "dark" class the layout puts on <html> (every look is dark).
 * With it off, this is the classic config: fixed colors, dark mode from the
 * system setting.
 */
const themesOn = isFeatureEnabled("themes");

const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;

function varScale(name: string) {
  return Object.fromEntries(SHADES.map((shade) => [shade, `rgb(var(--c-${name}-${shade}) / <alpha-value>)`]));
}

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

// Each look renames what these mean: in Neon Bar "purple" is the cyan tube,
// in Pixel Terminal it's phosphor green, in After Hours it's amber.
const themedColors = { gray: varScale("gray"), pink: varScale("pink"), purple: varScale("purple") };

const themedFonts = {
  sans: ["var(--theme-font-body)"],
  display: ["var(--theme-font-display)"],
  mono: ["var(--theme-font-mono)"],
};

const themedRadius = {
  none: "0",
  sm: "var(--r-sm)",
  DEFAULT: "var(--r)",
  md: "var(--r-md)",
  lg: "var(--r-lg)",
  xl: "var(--r-xl)",
  "2xl": "var(--r-2xl)",
  "3xl": "var(--r-3xl)",
  full: "var(--r-full)",
};

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: themesOn ? "class" : "media",
  theme: {
    extend: {
      ...(themesOn ? { fontFamily: themedFonts, borderRadius: themedRadius } : {}),
      dropShadow: {
        glow: themesOn ? 'var(--glow)' : '0 0 4px #fa0aa9'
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
      },
      animation: {
        'toast-in': 'toast-in 150ms ease-out',
        'scan-lock': 'scan-lock 700ms ease-out forwards',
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
      colors: themesOn ? themedColors : classicColors,
    },
  },
  plugins: [],
} satisfies Config;
