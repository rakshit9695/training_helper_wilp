/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: '#0b0d10',
        panel: '#14171c',
        panel2: '#1b1f26',
        line: '#262b33',
        accent: '#5b8def',
        accent2: '#7c5cff',
        ok: '#3ecf8e',
        warn: '#f5b04a',
        err: '#ef4f5b',
        muted: '#8a93a3',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
