import { describe, it, expect } from "vitest";
import { prepararAcaoAssistida } from "@/lib/copilot/acao-assistida.js";

describe("T635 · ação assistida sem executar", () => {
  it("mapeia recomendação de VLAN para rascunho de plano", () => {
    const prep = prepararAcaoAssistida("Criar VLAN 40 no switch de Campinas");
    expect(prep?.href).toContain("/automacao?intencao=");
    expect(prep?.label.toLowerCase()).toContain("sem submeter");
  });

  it("mapeia credencial sem sugerir leitura de segredo", () => {
    const prep = prepararAcaoAssistida("Rotacionar credencial RO do roteador");
    expect(prep?.href).toBe("/credenciais");
    expect(prep?.label.toLowerCase()).toContain("sem ler segredo");
  });

  it("nunca devolve ação executável implícita", () => {
    const prep = prepararAcaoAssistida("Verificar status do conector Nautobot");
    expect(prep?.label.toLowerCase()).toContain("somente leitura");
    expect(prep?.href).toBe("/conectores");
  });

  it("retorna null quando não há tela alvo clara", () => {
    expect(prepararAcaoAssistida("Aguardar próximo turno")).toBeNull();
  });
});
