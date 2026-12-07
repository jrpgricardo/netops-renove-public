import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FONTE = join(
  import.meta.dirname,
  "../../components/automacao/planos-ui.tsx",
);

describe("B-045 · painéis Preview / Aprovação / Execução", () => {
  it("PlanoDetalhe expõe âncoras de seção sem mudar endpoints", () => {
    const fonte = readFileSync(FONTE, "utf8");
    expect(fonte).toContain('href: "#preview"');
    expect(fonte).toContain('href: "#batfish"');
    expect(fonte).toContain('href: "#aprovacao"');
    expect(fonte).toContain('href: "#execucao"');
    expect(fonte).toContain('data-testid="painel-preview"');
    expect(fonte).toContain('data-testid="painel-aprovacao"');
    expect(fonte).toContain('data-testid="painel-execucao"');
    expect(fonte).toContain("BatfishPlanoPainel");
    expect(fonte).toContain("/api/automacao/planos/");
  });
});

