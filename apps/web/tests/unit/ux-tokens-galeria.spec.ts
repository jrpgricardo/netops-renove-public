import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");

describe("galeria · tokens NOC", () => {
  it("globals define tokens e utilitários netops-*", () => {
    const css = readFileSync(join(ROOT, "app/globals.css"), "utf8");
    expect(css).toContain("--netops-accent");
    expect(css).toContain(".netops-card");
    expect(css).toContain(".netops-link");
  });

  it("saúde e alertas usam tokens em vez de neutral hardcoded", () => {
    for (const rel of ["app/(org)/saude/page.tsx", "app/(org)/alertas/page.tsx"]) {
      const fonte = readFileSync(join(ROOT, rel), "utf8");
      expect(fonte).toContain("var(--netops-border)");
      expect(fonte).toContain("var(--netops-muted)");
      expect(fonte).not.toMatch(/border-neutral-800/);
    }
  });

  it("painel expõe dashboard denso e assistente", () => {
    const fonte = readFileSync(join(ROOT, "app/(org)/painel/page.tsx"), "utf8");
    expect(fonte).toContain("Saúde e atalhos");
    expect(fonte).toContain("AssistentePainel");
    expect(fonte).toContain("DonutChart");
    expect(fonte).toContain('href="/alertas"');
  });
});
