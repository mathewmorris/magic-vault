import { type Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  // After Hours look: always dark, set by the "dark" class in layout.tsx.
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        '2xl': '1.25rem',
        '3xl': '1.75rem',
      },
      dropShadow: {
        glow: '0 0 8px #e69f3c'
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
      colors: {
        // Plum dusk instead of plain gray.
        gray: {
          '50': '#f7f2f5',
          '100': '#ede3ea',
          '200': '#dac7d4',
          '300': '#c0a7b9',
          '400': '#a1879b',
          '500': '#806678',
          '600': '#604a5a',
          '700': '#46333f',
          '800': '#30222b',
          '900': '#20161d',
          '950': '#140d12',
        },
        // Rose, like the bar's back-wall lamps.
        pink: {
          '50': '#fff1f4',
          '100': '#ffe0e6',
          '200': '#fcc0cc',
          '300': '#f79bb0',
          '400': '#ee7593',
          '500': '#e05479',
          '600': '#c43d63',
          '700': '#9e2f4f',
          '800': '#75223b',
          '900': '#4d1727',
          '950': '#2e0d17',
        },
        // Warm amber lamplight.
        purple: {
          '50': '#fff8eb',
          '100': '#fdebc8',
          '200': '#f8d595',
          '300': '#f1bb62',
          '400': '#e69f3c',
          '500': '#cc8226',
          '600': '#a5661e',
          '700': '#7d4d1a',
          '800': '#573616',
          '900': '#3a2410',
          '950': '#24160a',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
