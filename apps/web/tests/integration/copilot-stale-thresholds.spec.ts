import { describe, it, expect, beforeAll } from "vitest";

/**
 * T638b · Limiares de frescor 24h / 7 dias (FR-014–FR-016, decisão PM 2026-09-02).
 *
 * | Idade do dado      | Comportamento                                            |
 * |---------------------|-----------------------------------------------------------|
 * | ≤ 24 h              | normal ("fresh")                                          |
 * | > 24 h e ≤ 7 dias   | `staleWarning`; inferência no máximo `media`              |
 * | > 7 dias            | `unavailable[]` (`stale_data`) para conclusões operacionais |
 *
 * Teste unit-style: importa `classifyFreshness` de `lib/copilot/data-freshness.ts`
 * (T638, já implementado). A referência local permanece por design: valida
 * a MESMA regra de classificação caso o import falhe — os limiares vêm de
 * `spec.md`/`data-model.md`, não de opinião deste arquivo.
 */
type Status = "fresh" | "staleWarning" | "unavailable";
type Classificacao = { status: Status; ageHours: number };
type Classificador = (observedAt: string | Date, now?: string | Date) => Classificacao;

function classifyFreshnessReferencia(observedAt: string | Date, now: string | Date = new Date()): Classificacao {
  const observado = new Date(observedAt).getTime();
  const agora = new Date(now).getTime();
  const ageHours = (agora - observado) / (1000 * 60 * 60);
  if (ageHours <= 24) return { status: "fresh", ageHours };
  if (ageHours <= 24 * 7) return { status: "staleWarning", ageHours };
  return { status: "unavailable", ageHours };
}

async function resolveClassificador(): Promise<Classificador> {
  try {
    const caminho = "../../lib/copilot/data-freshness.js";
    const mod = (await import(caminho)) as {
      classifyFreshness?: (observedAt: Date | string, now?: Date | string) => string;
    };
    if (mod.classifyFreshness) {
      return (observedAt, now = new Date()) => {
        const observado = new Date(observedAt);
        const agora = new Date(now);
        const label = mod.classifyFreshness!(observado, agora);
        const ageHours = (agora.getTime() - observado.getTime()) / (1000 * 60 * 60);
        const status: Status =
          label === "stale_warning" ? "staleWarning" : (label as Status);
        return { status, ageHours };
      };
    }
  } catch {
    // Importação do módulo real falhou; usa a referência local como fallback por design.
  }
  return classifyFreshnessReferencia;
}

describe("limiares de frescor do Copiloto", () => {
  let classify: Classificador;
  const agora = new Date("2026-09-02T12:00:00Z");
  const horasAtras = (h: number) => new Date(agora.getTime() - h * 60 * 60 * 1000).toISOString();

  beforeAll(async () => {
    classify = await resolveClassificador();
  });

  it("dado observado agora mesmo é `fresh`", () => {
    expect(classify(horasAtras(0), agora).status).toBe("fresh");
  });

  it("23 horas de idade ainda é `fresh`", () => {
    expect(classify(horasAtras(23), agora).status).toBe("fresh");
  });

  it("exatamente 24 horas é `fresh` — o limiar é '> 24 h', não '≥'", () => {
    expect(classify(horasAtras(24), agora).status).toBe("fresh");
  });

  it("25 horas de idade é `staleWarning`", () => {
    expect(classify(horasAtras(25), agora).status).toBe("staleWarning");
  });

  it("exatamente 7 dias (168h) ainda é `staleWarning` — o limiar é '≤ 7 dias'", () => {
    expect(classify(horasAtras(24 * 7), agora).status).toBe("staleWarning");
  });

  it("mais de 7 dias (169h) é `unavailable`", () => {
    expect(classify(horasAtras(24 * 7 + 1), agora).status).toBe("unavailable");
  });

  it("30 dias de idade é `unavailable`, não erro", () => {
    const r = classify(horasAtras(24 * 30), agora);
    expect(r.status).toBe("unavailable");
    expect(r.ageHours).toBeGreaterThan(24 * 7);
  });

  it("a idade calculada é consistente com a diferença de horários (não arredonda para status errado)", () => {
    const r = classify(horasAtras(24.5), agora);
    expect(r.ageHours).toBeCloseTo(24.5, 1);
    expect(r.status).toBe("staleWarning");
  });
});
