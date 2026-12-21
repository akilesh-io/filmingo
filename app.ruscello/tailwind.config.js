/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#146173",
        secondary: "#F22233",
        tertiary: "#BFAE99",
        primaryLight: "#16808C",
        secondaryLight: "#D97777",
      }
    },
  },
  plugins: [],
}
