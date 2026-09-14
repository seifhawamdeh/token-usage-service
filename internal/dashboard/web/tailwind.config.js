/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      colors: {
        ink: "#1B1815",
        paper: "#FAF7F0",
        panel: "#F1EBDC",
        rule: "#D8CFB8",
        muted: "#7A7160",
        meter: "#A8650C",
        "meter-dark": "#6E4207",
        "meter-light": "#D28A2E",
        "meter-dim": "#E8D2AE",
        signal: "#29655A",
        "signal-dim": "#D7E6E1",
        alert: "#A83A2C",
        "alert-dim": "#F0DAD5",
      },
      borderRadius: {
        DEFAULT: "0px",
        none: "0px",
        sm: "0px",
        md: "0px",
        lg: "0px",
        xl: "0px",
        "2xl": "0px",
        full: "9999px",
      },
    },
  },
  plugins: [],
}
