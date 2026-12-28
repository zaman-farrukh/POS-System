/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
        receipt: ['"Cascadia Mono"', '"JetBrains Mono"', '"Courier New"', 'monospace'],
      },
      colors: {
        pos: {
          bg: '#090d16',
          surface: '#111827',
          panel: '#161f33',
          border: '#25324d',
          accent: '#10b981',
          accentHover: '#059669',
          amber: '#f59e0b',
          danger: '#ef4444',
        },
      },
    },
  },
  plugins: [],
};
