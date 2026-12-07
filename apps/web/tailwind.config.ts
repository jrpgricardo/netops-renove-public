import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  // components/ alimenta OrgNav/shell — omitir purgeia gap-x-3/px-6 etc.
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: { extend: {} },
} satisfies Config;
