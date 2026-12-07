import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS, MATRIX } from "@netops/contracts";

const RAIZ = join(import.meta.dirname, "../..");

describe("T634 · feedback Copiloto", () => {
  it("ação copilot.feedback está na matriz para todos os papéis", () => {
    expect(ACTIONS).toContain("copilot.feedback");
    expect(MATRIX["copilot.feedback"]?.has("leitor")).toBe(true);
    expect(MATRIX["copilot.feedback"]?.has("analista_noc")).toBe(true);
  });

  it("migração 0075 e rota POST existem", () => {
    const sql = readFileSync(
      join(RAIZ, "../../db/migrations/0075_copilot_feedback.sql"),
      "utf8",
    );
    expect(sql).toContain("copilot_feedback");
    const rota = readFileSync(join(RAIZ, "app/api/copilot/feedback/route.ts"), "utf8");
    expect(rota).toContain("copilot.feedback");
    expect(rota).toContain("registrarFeedbackCopiloto");
  });

  it("UI thumbs não executa mutação de rede", () => {
    const ui = readFileSync(join(RAIZ, "components/copilot/feedback-thumbs.tsx"), "utf8");
    expect(ui).toContain("copilot-feedback");
    expect(ui).toContain("/api/copilot/feedback");
    expect(ui.toLowerCase()).not.toContain("executar plano");
  });
});
