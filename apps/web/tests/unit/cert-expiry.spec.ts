import { describe, it, expect } from "vitest";
import { avaliarVencimento, pendentes, DIAS_ATENCAO, DIAS_CRITICO } from "@/lib/identity/cert-expiry.js";

/**
 * T139 · Alerta de vencimento de certificado (FR-034).
 *
 * Certificado prestes a expirar **alerta antes de falhar**. Sem isso, o sintoma
 * chega como fronteira recusando tudo às três da manhã, e quem atende investiga
 * rede antes de investigar data.
 */
const agora = new Date("2026-08-29T12:00:00Z");
const emDias = (d: number) => new Date(agora.getTime() + d * 86_400_000);

describe("alerta de vencimento", () => {
  it("os limiares são 30 e 7 dias", () => {
    expect(DIAS_ATENCAO).toBe(30);
    expect(DIAS_CRITICO).toBe(7);
  });

  it.each([
    [365, "ok"],
    [31, "ok"],
    [30, "atencao"],
    [8, "atencao"],
    [7, "critico"],
    [1, "critico"],
    [0, "critico"],
    [-1, "vencido"],
    [-30, "vencido"],
  ])("faltando %s dias, a severidade é %s", (dias, esperada) => {
    expect(avaliarVencimento("worker-1", emDias(dias), agora).severidade).toBe(esperada);
  });

  it("arredonda para baixo: 7,9 dias ainda é crítico", () => {
    // Arredondar para cima daria um dia de folga que não existe.
    const quase = new Date(agora.getTime() + 7.9 * 86_400_000);
    const a = avaliarVencimento("worker-1", quase, agora);
    expect(a.diasRestantes).toBe(7);
    expect(a.severidade).toBe("critico");
  });

  it("crítico manda rotacionar AGORA e diz o que acontece se não rotacionar", () => {
    const a = avaliarVencimento("worker-1", emDias(3), agora);
    expect(a.mensagem).toMatch(/agora/i);
    expect(a.mensagem).toMatch(/recusa tudo/i);
  });

  it("vencido diz há quantos dias e que a fronteira já está recusando", () => {
    const a = avaliarVencimento("worker-1", emDias(-5), agora);
    expect(a.diasRestantes).toBe(-5);
    expect(a.mensagem).toMatch(/venceu há 5 dia/);
    expect(a.mensagem).toMatch(/recusando/i);
  });

  it("a mensagem identifica o certificado sem expor conteúdo", () => {
    const a = avaliarVencimento("worker-1", emDias(10), agora);
    expect(a.mensagem).toContain("worker-1");
    expect(a.mensagem).not.toMatch(/BEGIN|MII|-----/);
  });

  it("pendentes ordena do mais urgente ao menos, e omite os saudáveis", () => {
    const lista = [
      avaliarVencimento("ok-1", emDias(90), agora),
      avaliarVencimento("atencao-1", emDias(20), agora),
      avaliarVencimento("vencido-1", emDias(-2), agora),
      avaliarVencimento("critico-1", emDias(3), agora),
    ];
    expect(pendentes(lista).map((a) => a.certificado)).toEqual([
      "vencido-1", "critico-1", "atencao-1",
    ]);
  });
});
