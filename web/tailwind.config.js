/** Cores ligadas a variáveis CSS definidas pela identidade visual de cada empresa. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: v('primary'), brand2: v('secondary'), btn: v('button'), 'btn-ink': v('button-text'),
        bg: v('background'), surface: v('surface'), ink: v('text'), menu: v('menu'), 'menu-ink': v('menu-text'),
      },
      borderRadius: { brand: 'var(--radius)', 'brand-sm': 'calc(var(--radius) * 0.6)' },
      fontFamily: { brand: ['var(--font)', 'Inter', 'system-ui', 'sans-serif'] },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-in': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
      },
      animation: { 'fade-in': 'fade-in .18s ease-out', 'slide-in': 'slide-in .2s ease-out' },
    },
  },
  plugins: [],
}
