import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../..");

describe("B-046 · Batfish na jornada do plano", () => {
  it("migração 0074 adiciona plan_id em batfish_validation", () => {
    const sql = readFileSync(
      join(RAIZ, "../../db/migrations/0074_batfish_validation_plan.sql"),
      "utf8",
    );
    expect(sql).toContain("plan_id");
    expect(sql).toContain("automation_plan");
  });

  it("domínio lista por plano e grava plan_id na validação", () => {
    const fonte = readFileSync(join(RAIZ, "lib/ops/batfish.ts"), "utf8");
    expect(fonte).toContain("listarValidacoesPorPlano");
    expect(fonte).toContain("planId");
    expect(fonte).toContain("plan_id");
  });

  it("rota /api/automacao/planos/[id]/batfish exige plan.read e batfish.*", () => {
    const rota = readFileSync(
      join(RAIZ, "app/api/automacao/planos/[id]/batfish/route.ts"),
      "utf8",
    );
    expect(rota).toContain("automation.plan.read");
    expect(rota).toContain("batfish.read");
    expect(rota).toContain("batfish.validate");
    expect(rota).toContain("listarValidacoesPorPlano");
  });

  it("painel UI expõe limitações e associação ao plano", () => {
    const ui = readFileSync(
      join(RAIZ, "components/automacao/batfish-plano-painel.tsx"),
      "utf8",
    );
    expect(ui).toContain("painel-batfish-plano");
    expect(ui).toContain("não substitui validação em produção");
    expect(ui).toContain("Validar e associar ao plano");
  });
});
