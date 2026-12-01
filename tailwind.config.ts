import { type Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  // Neon Bar look: always dark, set by the "dark" class in layout.tsx.
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      dropShadow: {
        glow: '0 0 6px #ff2bb3'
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
        // Night sky: deep blue-violet instead of plain gray.
        gray: {
          '50': '#f3f1ff',
          '100': '#e4e0fb',
          '200': '#c9c2ef',
          '300': '#a9a0dc',
          '400': '#8a80c2',
          '500': '#6a619f',
          '600': '#4e4680',
          '700': '#362f60',
          '800': '#241e45',
          '900': '#150f2e',
          '950': '#0b0820',
        },
        // Neon sign magenta.
        pink: {
          '50': '#fff0fa',
          '100': '#ffd6f3',
          '200': '#ffaee6',
          '300': '#ff85d8',
          '400': '#ff4fc6',
          '500': '#ff2bb3',
          '600': '#e0119b',
          '700': '#b30a7c',
          '800': '#85075c',
          '900': '#57043d',
          '950': '#33022a',
        },
        // Electric cyan, the second neon tube.
        purple: {
          '50': '#ecfeff',
          '100': '#c8f7fb',
          '200': '#97eef7',
          '300': '#5fe2f2',
          '400': '#2dd0e6',
          '500': '#14b3cc',
          '600': '#0f8ea6',
          '700': '#106f84',
          '800': '#10556a',
          '900': '#0e3f52',
          '950': '#082836',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
