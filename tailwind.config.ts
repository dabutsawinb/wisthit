import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Medical-calm green palette
        brand: {
          50: "#f1faf4",
          100: "#dff3e6",
          200: "#bfe6cd",
          300: "#94d3ad",
          400: "#65bd8a",
          500: "#3fa16b", // primary
          600: "#2e8355",
          700: "#256946",
          800: "#1e533a",
          900: "#193f2e",
        },
        // Off-white surfaces (not too bright)
        paper: {
          50: "#fafbf9",
          100: "#f4f7f2",
          200: "#eaf0e7",
          300: "#dbe4d7",
        },
        ink: {
          900: "#12231a",
          700: "#2a3d33",
          500: "#56685e",
          400: "#7b8a80",
          300: "#a0ada5",
        },
      },
      boxShadow: {
        soft: "0 1px 2px rgba(18, 35, 26, 0.04), 0 4px 16px rgba(18, 35, 26, 0.05)",
        ring: "0 0 0 3px rgba(63, 161, 107, 0.15)",
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Noto Sans Thai",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
