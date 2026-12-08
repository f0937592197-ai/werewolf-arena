import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#08070d',
        midnight: '#0f0c1b',
        velvet: '#171229',
        plum: '#241a3e',
        crimson: '#9e1b32',
        blood: '#c81e3a',
        gold: '#d4af37',
        'gold-light': '#f3d87a',
        silver: '#c8d0e0',
      },
      fontFamily: {
        display: ['Cinzel', '"Noto Serif TC"', 'serif'],
        serif: ['"Noto Serif TC"', 'serif'],
        sans: ['"Noto Sans TC"', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        pulseGold: {
          '0%, 100%': { boxShadow: '0 0 12px rgba(212, 175, 55, 0.35)' },
          '50%': { boxShadow: '0 0 26px rgba(212, 175, 55, 0.75)' },
        },
        mistDrift: {
          '0%': { transform: 'translateX(-4%) translateY(0%)' },
          '50%': { transform: 'translateX(4%) translateY(-2%)' },
          '100%': { transform: 'translateX(-4%) translateY(0%)' },
        },
      },
      animation: {
        'float-slow': 'floatSlow 5s ease-in-out infinite',
        'pulse-gold': 'pulseGold 2.4s ease-in-out infinite',
        'mist-drift': 'mistDrift 18s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
