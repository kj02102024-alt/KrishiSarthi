/** @type {import('tailwindcss').Config} */
export default {
  content: ['./public/**/*.{html,js}'],
  theme: {
    extend: {
      colors: {
        forest: {
          50: '#effaf4', 100: '#d9f2e4', 200: '#b7e5cd', 300: '#87d0ab', 400: '#50b382',
          500: '#2d9665', 600: '#1f7950', 700: '#1b6143', 800: '#194d38', 900: '#12372a', 950: '#09241b',
        },
        leaf: { 300: '#c8f19f', 400: '#a8e278', 500: '#8fd357' },
        ivory: { 50: '#fbfcf7', 100: '#f6f6ed', 200: '#eeeede' },
        earth: { 100: '#f3e7d3', 500: '#a66b32', 700: '#75502c' },
      },
      fontFamily: { sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'] },
      boxShadow: {
        soft: '0 12px 40px -24px rgba(18,55,42,.28)',
        lift: '0 20px 50px -24px rgba(18,55,42,.35)',
        ring: '0 0 0 1px rgba(18,55,42,.08)',
      },
      borderRadius: { '4xl': '2rem' },
    },
  },
  plugins: [],
};
