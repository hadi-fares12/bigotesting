/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        tiktok: {
          pink: '#FE2C55',
          cyan: '#25F4EE',
          dark: '#010101',
          card: '#121212',
          border: '#27272a'
        }
      }
    },
  },
  plugins: [],
}
