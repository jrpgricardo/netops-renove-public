import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ_WEB = join(import.meta.dirname, "../..");
const TW = join(RAIZ_WEB, "tailwind.config.ts");
const SIDEBAR = join(RAIZ_WEB, "components/shell/sidebar.tsx");

/**
 * Fase 0 — o CSS de produção omitia utilitários usados só em components/
 * (gap-x-3, gap-y-1, px-6), colando o menu horizontal.
 * Fase 1 — shell sidebar usa gap-2 / px-3 / px-4; content precisa continuar
 * cobrindo components/.
 */
describe("tailwind content — scan de components/", () => {
  it("content inclui ./components/**/*.{ts,tsx}", () => {
    const fonte = readFileSync(TW, "utf8");
    expect(fonte).toContain("./components/**/*.{ts,tsx}");
  });

  it("darkMode class para temas NetworkAI", () => {
    const fonte = readFileSync(TW, "utf8");
    expect(fonte).toContain('darkMode: "class"');
  });

  it("sidebar shell usa utilitários que precisam sobreviver ao purge", () => {
    const fonte = readFileSync(SIDEBAR, "utf8");
    expect(fonte).toContain("gap-2");
    expect(fonte).toContain("px-3");
    expect(fonte).toContain("px-4");
  });
});
