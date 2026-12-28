/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
        receipt: ['"Cascadia Mono"', '"JetBrains Mono"', '"Courier New"', 'monospace'],
      },
      colors: {
        pos: {
          bg: 'var(--pos-bg)',
          surface: 'var(--pos-surface)',
          panel: 'var(--pos-panel)',
          chip: 'var(--pos-chip)',
          border: 'var(--pos-border)',
          hover: 'var(--pos-hover)',
          text: 'var(--pos-text)',
          secondary: 'var(--pos-text-secondary)',
          muted: 'var(--pos-muted)',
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
