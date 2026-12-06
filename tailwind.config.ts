import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="obsidian"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: {
          DEFAULT: "#100D12",
          deep: "#09090B",
          surface: "#17131A",
          elevated: "#1F1A24",
        },
        rose: {
          aurevia: "#D88FA6",
          accent: "#ECADC0",
        },
        gold: {
          champagne: "#C9A45C",
          light: "#E8D2A0",
        },
        pearl: {
          white: "#F8F5F0",
          surface: "#FFFFFF",
          muted: "#EFECE6",
        },
        silver: {
          muted: "#A1A1AA",
        },
        surface: {
          bg: "var(--bg-primary)",
          card: "var(--bg-surface)",
          elevated: "var(--bg-elevated)",
          glass: "var(--bg-glass)",
        },
        ink: {
          primary: "var(--text-primary)",
          secondary: "var(--text-secondary)",
          muted: "var(--text-muted)",
        },
        accent: {
          rose: "var(--accent-rose)",
          roseBright: "var(--accent-rose-bright)",
          gold: "var(--accent-gold)",
          goldLight: "var(--accent-gold-light)",
        },
        status: {
          positive: "var(--status-positive)",
          negative: "var(--status-negative)",
          warning: "var(--status-warning)",
          info: "var(--status-info)",
        },
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', '"Playfair Display"', "Georgia", "serif"],
        sans: ['"Plus Jakarta Sans"', '"Inter"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        luxury: "0 20px 50px -15px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(201, 164, 92, 0.14)",
        "luxury-light": "0 16px 40px -15px rgba(16, 13, 18, 0.08), 0 0 0 1px rgba(201, 164, 92, 0.22)",
        "rose-glow": "0 0 40px -10px rgba(216, 143, 166, 0.28)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
    },
  },
  plugins: [],
};

export default config;
