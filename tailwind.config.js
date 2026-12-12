/** @type {import('tailwindcss').Config} */
export default {
  content: ["./www/index.html", "./www/js/**/*.js"],
  theme: {
    extend: {
      colors: {
        bg: "var(--bg)",
        surface: "var(--surface)",
        surface2: "var(--surface-2)",
        border: "var(--border)",
        text: "var(--text)",
        muted: "var(--muted)",
        accent: "var(--accent)",
        highlight: "var(--highlight)"
      }
    }
  },
  plugins: []
};
