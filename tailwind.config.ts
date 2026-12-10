import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: '#03152C',
          light: '#0A2647',
          softer: '#123A63',
        },
        brand: {
          DEFAULT: '#2563EB',
          dark: '#1D4ED8',
          light: '#DBEAFE',
        },
        surface: '#F6F8FB',
      },
      boxShadow: {
        card: '0 1px 2px rgba(3, 21, 44, 0.06), 0 1px 3px rgba(3, 21, 44, 0.08)',
      },
    },
  },
  plugins: [],
};

export default config;
