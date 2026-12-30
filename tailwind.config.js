/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0a1526',
          900: '#0f1f38',
          800: '#162c4e',
          700: '#1f3d6b',
          600: '#29508a',
        },
      },
    },
  },
  plugins: [],
};
