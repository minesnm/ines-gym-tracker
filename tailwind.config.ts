import type { Config } from "tailwindcss";

export default {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#2E2B35",   // soft plum-black for text
        mist: "#F4F3F6",  // quiet surfaces
        line: "#E8E6EC",  // hairlines
        // "soft" shades are for fills and the chart; the deeper ones are
        // for buttons and text, so white text on them stays readable.
        blush: { DEFAULT: "#B8606A", soft: "#E8B4B8", tint: "#FBF1F2" },
        sage: { DEFAULT: "#5F7A59", soft: "#A9C2A3", tint: "#F1F5EF" },
      },
      fontFamily: {
        sans: ["var(--font-jost)", "system-ui", "sans-serif"],
      },
      keyframes: {
        "slide-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
      },
      animation: {
        "slide-up": "slide-up 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
        "fade-in": "fade-in 0.25s ease-out",
      },
    },
  },
  plugins: [],
} satisfies Config;
