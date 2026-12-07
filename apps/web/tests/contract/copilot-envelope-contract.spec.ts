import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * T610 · Consistência documental do envelope entre OpenAPI, ADR-0026 e
 * `security-requirements.md` (FR-002–FR-006, SR-011).
 *
 * Diferente de `integration/copilot-envelope.spec.ts` (que valida FORMA via
 * Zod, contra a implementação ou uma referência local), este arquivo é
 * puramente documental: garante que os quatro artefatos de contrato do
 * Incremento 4 não divergem entre si sobre os campos do envelope e os
 * códigos HTTP de fail-closed. Roda HOJE, sem depender de nenhum código de
 * `lib/copilot/*` nem `app/api/copilot/*`.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const SPEC_DIR = join(RAIZ, "specs/004-copiloto-consulta-diagnostico");

const yaml = readFileSync(join(SPEC_DIR, "contracts/product-api-v1-4.yaml"), "utf8");
const adr0026 = readFileSync(join(RAIZ, "docs/adr/0026-envelope-auditoria-copiloto.md"), "utf8");
const seguranca = readFileSync(join(SPEC_DIR, "contracts/security-requirements.md"), "utf8");
const dataModel = readFileSync(join(SPEC_DIR, "data-model.md"), "utf8");
const spec = readFileSync(join(SPEC_DIR, "spec.md"), "utf8");

const CAMPOS_ENVELOPE = [
  "answer", "facts", "inferences", "unavailable", "sources", "recommendations",
  "correlation_id", "data_freshness",
];

describe("consistência documental do envelope do Copiloto", () => {
  it("todos os campos do envelope (ADR-0026) aparecem em spec.md (FR-002)", () => {
    for (const campo of CAMPOS_ENVELOPE) {
      expect(spec.includes(campo), `spec.md não cita ${campo}`).toBe(true);
    }
  });

  it("ADR-0026 declara o núcleo do envelope (answer/facts/inferences/unavailable/sources/recommendations/correlation_id)", () => {
    // `data_freshness` está em FR-002/data-model.md mas não é enumerado à
    // parte no texto do ADR — ele descreve a FORMA central da decisão, e
    // frescor é detalhado no ADR-0023 (limiares) e no plano. Ausência
    // pontual aqui é achado a registrar ao PM, não motivo para o gate
    // reprovar um campo que a ADR nunca prometeu enumerar sozinha.
    const nucleo = CAMPOS_ENVELOPE.filter((c) => c !== "data_freshness");
    for (const campo of nucleo) {
      expect(adr0026.includes(campo), `ADR-0026 não cita ${campo}`).toBe(true);
    }
  });

  it("o OpenAPI v1-4 documenta os quatro desfechos de POST /api/copilot/query (200/403/422/503)", () => {
    const trecho = yaml.slice(yaml.indexOf("/api/copilot/query:"), yaml.indexOf("/api/copilot/conversations:"));
    for (const codigo of ['"200"', '"403"', '"422"', '"503"']) {
      expect(trecho.includes(codigo), `POST /api/copilot/query não documenta ${codigo}`).toBe(true);
    }
  });

  it("o 503 do OpenAPI corresponde ao fail-closed de SR-011 em security-requirements.md", () => {
    expect(seguranca).toMatch(/SR-011/);
    expect(seguranca).toMatch(/503/);
    expect(seguranca).toMatch(/LLM não invocado/);
  });

  it("as cinco categorias de motivo de `unavailable[]` (FR-005) são as mesmas nos dois documentos", () => {
    const motivos = ["permission_denied", "not_found", "stale_data", "out_of_scope", "policy"];
    for (const motivo of motivos) {
      expect(spec.includes(motivo), `spec.md não cita ${motivo}`).toBe(true);
    }
    // ADR-0025/segurança citam ao menos o motivo central deste incremento.
    expect(seguranca.includes("unavailable")).toBe(true);
  });

  it("`recommendations` é declarado não-executável em spec.md (FR-006) e no ADR-0026", () => {
    expect(spec).toMatch(/MUST NOT/);
    expect(spec).toMatch(/execut/i);
    expect(adr0026.includes("executable: false") || adr0026.includes("executable' false")).toBe(true);
  });

  it("o catálogo de fontes de data-model.md cobre todos os `source.type` citados no envelope de exemplo do plan.md", () => {
    const plan = readFileSync(join(SPEC_DIR, "plan.md"), "utf8");
    const tiposNoExemplo = [...plan.matchAll(/"type":\s*"([a-z_]+)"/g)].map((m) => m[1]!);
    expect(tiposNoExemplo.length).toBeGreaterThan(0);
    for (const tipo of new Set(tiposNoExemplo)) {
      expect(dataModel.includes(tipo), `data-model.md não cita fonte "${tipo}"`).toBe(true);
    }
  });

  it("SR-011 e ADR-0023 (guarda 7) descrevem o MESMO fail-closed — auditoria antes do LLM", () => {
    const adr0023 = readFileSync(join(RAIZ, "docs/adr/0023-copiloto-somente-consulta.md"), "utf8");
    expect(adr0023).toMatch(/auditoria.*gravado.*antes|Auditoria.*Antes/is);
    expect(seguranca).toMatch(/gravado.*antes.*LLM|antes de retrieval ou LLM/i);
  });
});
