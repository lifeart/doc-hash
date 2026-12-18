/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,gjs,gts}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f4f9',
          100: '#dbe4ef',
          600: '#2f5584',
          700: '#234470',
          800: '#1a3456',
        },
      },
    },
  },
  plugins: [],
};
