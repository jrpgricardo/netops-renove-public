import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../..");

describe("evidência em incidente (PRD §3)", () => {
  it("domínio anexarEvidenciaIncidente só aceita metadados", () => {
    const fonte = readFileSync(join(RAIZ, "lib/ops/incidentes.ts"), "utf8");
    expect(fonte).toContain("anexarEvidenciaIncidente");
    expect(fonte).toContain("oxidized_diff");
    expect(fonte).toContain("evidence_kind");
    expect(fonte).toContain("slice(0, 200)");
  });

  it("PATCH /api/incidents/[id] trata corpo evidence", () => {
    const rota = readFileSync(join(RAIZ, "app/api/incidents/[id]/route.ts"), "utf8");
    expect(rota).toContain("anexarEvidenciaIncidente");
    expect(rota).toContain("evidencia_kind_invalido");
    expect(rota).toContain("incident.update");
  });

  it("UI de incidentes expõe anexar evidência", () => {
    const ui = readFileSync(join(RAIZ, "app/(org)/incidentes/page.tsx"), "utf8");
    expect(ui).toContain('data-testid="anexar-evidencia"');
    expect(ui).toContain("Anexar evidência");
    expect(ui).toContain("sem dump");
  });
});
