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
          50: '#EEF3F0',
          100: '#DAE5DF',
          200: '#B5CBC0',
          300: '#88AE9D',
          400: '#4D7E6B',
          500: '#2F5C4B',
          600: '#1F4437',
          700: '#173429',
          800: '#11271F',
          900: '#0C1C16',
        },
        canvas: '#F3F0EA',
        charcoal: '#141917',
        linen: '#FAF8F4',
        brand: {
          forest: '#1F4437',
          mint: '#4D7E6B',
          amber: '#D99B26',
        },
        urgency: {
          light: '#FEF6DF',
          DEFAULT: '#D99B26',
          dark: '#9A5B0A',
        }
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(20, 25, 23, 0.06), 0 6px 18px rgba(31, 68, 55, 0.05)',
        elevated: '0 12px 30px rgba(31, 68, 55, 0.12)',
      }
    },
  },
  plugins: [],
};
