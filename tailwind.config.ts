import { type Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx}"],
  // Pixel Terminal look: always dark, set by the "dark" class in layout.tsx.
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--font-body)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        none: '0',
        sm: '0',
        DEFAULT: '0',
        md: '0',
        lg: '0',
        xl: '0',
        '2xl': '0',
        '3xl': '0',
        full: '0',
      },
      dropShadow: {
        glow: '0 0 4px #2fd977'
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
        // CRT glass: dark green-black instead of plain gray.
        gray: {
          '50': '#eef6f3',
          '100': '#d9ebe5',
          '200': '#b4d3c9',
          '300': '#8fb5a9',
          '400': '#6f978b',
          '500': '#557a6f',
          '600': '#3f5e55',
          '700': '#2c453e',
          '800': '#1d302b',
          '900': '#12201c',
          '950': '#0a1411',
        },
        // Raspberry, for buttons and highlights.
        pink: {
          '50': '#fff0f5',
          '100': '#ffd9e6',
          '200': '#ffb0cc',
          '300': '#ff86b1',
          '400': '#ff5c96',
          '500': '#f2367a',
          '600': '#d61f63',
          '700': '#ab154e',
          '800': '#7f0f3a',
          '900': '#540a26',
          '950': '#330517',
        },
        // Phosphor green, the terminal's own glow.
        purple: {
          '50': '#eafff2',
          '100': '#c9fddc',
          '200': '#96f7bc',
          '300': '#5eec98',
          '400': '#2fd977',
          '500': '#17b85e',
          '600': '#10924b',
          '700': '#0f723d',
          '800': '#0e5631',
          '900': '#0b3d24',
          '950': '#062616',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
