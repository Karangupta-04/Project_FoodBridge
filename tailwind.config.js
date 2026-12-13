/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        forest: {
          50: '#EEF7F3',
          100: '#D4ECE1',
          200: '#A9D9C3',
          300: '#7BC3A4',
          400: '#43A875',
          500: '#24855F',
          600: '#176B4D',
          700: '#12543C',
          800: '#0E412F',
          900: '#0A2E21',
        },
        canvas: '#F8FAF7',
        charcoal: '#202A26',
        brand: {
          forest: '#073B2A',
          mint: '#3B9B70',
          amber: '#E8A23A',
        },
        urgency: {
          light: '#FEF7E0',
          DEFAULT: '#E8A23A',
          dark: '#B45309',
        }
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(32, 42, 38, 0.06), 0 4px 14px rgba(32, 42, 38, 0.04)',
        elevated: '0 8px 28px rgba(23, 107, 77, 0.10)',
      }
    },
  },
  plugins: [],
};
