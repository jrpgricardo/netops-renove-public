import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  THEME_STORAGE_KEY,
  isThemePreference,
  resolveTheme,
} from "@/lib/theme/theme.js";

const ROOT = join(import.meta.dirname, "../..");

describe("tema NetworkAI", () => {
  it("resolveTheme respeita light/dark/system", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("chave e preferências válidas", () => {
    expect(THEME_STORAGE_KEY).toBe("networkai-theme");
    expect(isThemePreference("light")).toBe(true);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("system")).toBe(true);
    expect(isThemePreference("neon")).toBe(false);
  });

  it("root layout carrega ThemeProvider e boot script", () => {
    const fonte = readFileSync(join(ROOT, "app/layout.tsx"), "utf8");
    expect(fonte).toContain("ThemeProvider");
    expect(fonte).toContain("THEME_BOOT_SCRIPT");
    expect(fonte).toContain("NetworkAI");
  });

  it("login usa hero + marca NetworkAI", () => {
    const page = readFileSync(join(ROOT, "app/(auth)/login/page.tsx"), "utf8");
    const form = readFileSync(join(ROOT, "app/(auth)/login/login-form.tsx"), "utf8");
    expect(page).toContain("/brand/login-hero.png");
    expect(page).toContain("NetworkAI");
    expect(page).toMatch(/<h1[^>]*>\s*NetworkAI\s*<\/h1>/);
    expect(form).not.toContain("sr-only");
  });

  it("shell mobile expõe drawer com Administração, Ajuda e Sair", () => {
    const menu = readFileSync(join(ROOT, "components/shell/mobile-menu.tsx"), "utf8");
    const topbar = readFileSync(join(ROOT, "components/shell/topbar.tsx"), "utf8");
    expect(topbar).toContain("MobileMenu");
    expect(menu).toContain("Administração");
    expect(menu).toContain("Ajuda");
    expect(menu).toContain("LogoutButton");
    expect(menu).toContain("mobile-menu-toggle");
    expect(menu).toContain("matchMedia");
    expect(menu).toContain("onClick={close}");
    expect(menu).toContain("SELETOR_FOCAVEL");
  });

  it("botão desabilitado usa cinza sólido, sem opacidade no primário", () => {
    const css = readFileSync(join(ROOT, "app/globals.css"), "utf8");
    expect(css).not.toContain("disabled:opacity-60");
    expect(css).toContain("button:disabled:hover");
    expect(css).toContain("opacity: 1 !important");
    expect(css).toContain("background-color: #374151 !important");
    expect(css).toContain("color: #f9fafb !important");
    expect(css).toContain("--netops-accent-strong: #0369a1");
  });

  it("mudanças aplica toPlanResponse (B-027)", () => {
    const fonte = readFileSync(join(ROOT, "app/(org)/mudancas/page.tsx"), "utf8");
    expect(fonte).toContain("toPlanResponse");
    expect(fonte).toContain("Intenção omitida para este perfil");
  });
});

