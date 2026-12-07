import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { PainelIntencaoRollback, type IntencaoRollbackUi } from "../../components/automacao/planos-ui.js";

const TEXTO =
  "O resultado do envio não foi confirmado. Um novo launch automático está bloqueado para evitar duplicidade.";

function intent(status: string): IntencaoRollbackUi {
  return {
    status,
    created_at: "2026-10-14T12:00:00.000Z",
    updated_at: "2026-10-14T12:05:00.000Z",
    execution_id: "exec-1",
    compensation_execution_id: null,
    correlation_id: "corr-1",
    diagnostico: status === "pendente"
      ? "Rollback automático ainda não foi enviado."
      : TEXTO,
  };
}

function texto(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(texto).join(" ");
  if (isValidElement(node)) {
    return texto((node.props as { children?: ReactNode }).children);
  }
  return "";
}

function temBotao(node: ReactNode): boolean {
  if (node == null || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(temBotao);
  if (isValidElement(node)) {
    if (node.type === "button") return true;
    return temBotao((node.props as { children?: ReactNode }).children);
  }
  return false;
}

describe("PainelIntencaoRollback", () => {
  it("mostra incerteza sem botão de retry e sem tratar persistência como sucesso", () => {
    for (const status of ["tentativa_iniciada", "resultado_incerto"]) {
      const painel = PainelIntencaoRollback({ intent: intent(status) });
      const marcado = texto(painel);
      expect(marcado).toContain(TEXTO);
      expect(marcado).toContain(status);
      expect(marcado).toContain("exec-1");
      expect(marcado).toContain("corr-1");
      expect(marcado).not.toMatch(/sucesso/i);
      expect(marcado).not.toMatch(/retry|tentar novamente/i);
      expect(temBotao(painel)).toBe(false);
    }
  });

  it("pendente não aparece como envio concluído", () => {
    const painel = PainelIntencaoRollback({ intent: intent("pendente") });
    expect(texto(painel)).toContain("ainda não foi enviado");
    expect(temBotao(painel)).toBe(false);
  });
});
