import { describe, it, expect } from "vitest";
import {
  TOLERANCIA_SEGUNDOS,
  DERIVA_CRITICA_SEGUNDOS,
  classificarDeriva,
  dentroDaTolerancia,
  dentroDaJanela,
  medirDeriva,
} from "@/lib/identity/clock.js";

/**
 * T125 · Tolerância de relógio na aplicação (FR-034, ADR-0012).
 *
 * O número precisa ser o MESMO do worker: divergir faria os dois lados
 * discordarem sobre a mesma claim, e a recusa apareceria de um lado só —
 * sintoma que ninguém consegue reproduzir olhando um serviço de cada vez.
 */
describe("tolerância de relógio", () => {
  it("é de ±60 s, com crítico no dobro", () => {
    expect(TOLERANCIA_SEGUNDOS).toBe(60);
    expect(DERIVA_CRITICA_SEGUNDOS).toBe(120);
  });

  it.each([0, 1.5, -1.5, 59.9, -60])("deriva de %s s é sincronizado", (d) => {
    const r = classificarDeriva(d);
    expect(r.estado).toBe("sincronizado");
    expect(dentroDaTolerancia(r)).toBe(true);
  });

  it.each([60.1, -90, 119.9])("deriva de %s s é 'deriva' — ainda absorvível", (d) => {
    const r = classificarDeriva(d);
    expect(r.estado).toBe("deriva");
    expect(dentroDaTolerancia(r)).toBe(true);
    expect(r.detalhe).toContain("sincronização de tempo");
  });

  it.each([120, -120, 3600])("deriva de %s s é crítica", (d) => {
    const r = classificarDeriva(d);
    expect(r.estado).toBe("deriva_critica");
    expect(dentroDaTolerancia(r)).toBe(false);
    // A mensagem manda corrigir o NTP, não o certificado — é a confusão que o
    // ADR-0012 existe para evitar.
    expect(r.detalhe).toContain("NTP");
    expect(r.detalhe).toContain("certificados");
  });

  it("não medido é DESCONHECIDO, jamais saudável", () => {
    const r = classificarDeriva(null);
    expect(r.estado).toBe("desconhecido");
    // Afirmar saúde sem ter medido é pior que admitir que não se sabe.
    expect(dentroDaTolerancia(r)).toBe(false);
    expect(r.derivaSegundos).toBeNull();
  });

  it("deriva positiva é relógio local adiantado", () => {
    expect(medirDeriva(1_000, 1_030_000).derivaSegundos).toBeCloseTo(30);
  });

  it("deriva negativa é relógio local atrasado, e 200 s é crítico", () => {
    const r = medirDeriva(1_200, 1_000_000);
    expect(r.derivaSegundos).toBeCloseTo(-200);
    expect(r.estado).toBe("deriva_critica");
  });

  it("sem referência, a medida é desconhecida", () => {
    expect(medirDeriva(null).estado).toBe("desconhecido");
  });

  it.each([
    [1000, 1000, true],
    [1060, 1000, true],
    [1000, 1060, true],
    [1061, 1000, false],
    [1000, 1061, false],
  ])("janela(%s, %s) = %s — tolerância nos dois sentidos", (v, ref, esperado) => {
    expect(dentroDaJanela(v, ref)).toBe(esperado);
  });

  it("o detalhe nunca ecoa configuração nem segredo", () => {
    for (const d of [0, 90, 300, null]) {
      const detalhe = classificarDeriva(d).detalhe.toLowerCase();
      for (const proibido of ["token", "senha", "secret", "bao_", "http://"]) {
        expect(detalhe, `detalhe não pode conter ${proibido}`).not.toContain(proibido);
      }
    }
  });
});
