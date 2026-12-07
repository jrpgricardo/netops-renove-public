/** Preferência de tema NetworkAI (Fase 1). */
export const THEME_STORAGE_KEY = "networkai-theme";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export function isThemePreference(v: unknown): v is ThemePreference {
  return v === "light" || v === "dark" || v === "system";
}

export function resolveTheme(
  preference: ThemePreference,
  systemDark: boolean,
): ResolvedTheme {
  if (preference === "system") return systemDark ? "dark" : "light";
  return preference;
}

/** Script inline: evita flash antes da hidratação. */
export const THEME_BOOT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var p=localStorage.getItem(k)||'system';var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var r=p==='dark'|| (p!=='light'&&d);var e=document.documentElement;e.classList.toggle('dark',r);e.dataset.theme=r?'dark':'light';}catch(e){}})();`;
