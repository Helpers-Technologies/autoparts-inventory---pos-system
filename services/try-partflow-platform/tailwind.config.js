/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Alexandria", "Poppins", "system-ui", "-apple-system", "sans-serif"],
        latin: ["Poppins", "Alexandria", "sans-serif"],
      },
      colors: {
        dt: {
          blue: "#0a4fd1",
          deep: "#063a9e",
          black: "#0a0a0d",
          ink: "#101114",
          muted: "#47566c",
          gray: "#8b95a8",
          line: "#dce0e7",
          surface: "#f7f8fa",
        },
      },
    },
  },
  plugins: [],
};
