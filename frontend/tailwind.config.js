/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: 'rgb(var(--color-primary-rgb, 30 58 138) / <alpha-value>)',
        'on-primary': 'var(--color-on-primary, #FFFFFF)',
      },
    },
  },
  plugins: [],
};
