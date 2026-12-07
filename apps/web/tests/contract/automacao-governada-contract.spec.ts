import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";
import { lerRotas, lerCelulas } from "./route-permission-parity-2.spec.js";

/**
 * T839 · Paridade rota ↔ matriz do Incremento 5 (Corte A — Automação Governada).
 *
 * Mesma lógica de `route-permission-parity-3.spec.ts`, aplicada ao contrato
 * `api-automacao-governada-v1.yaml` e à matriz local do incremento.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(
  RAIZ,
  "specs/0042-automacao-governada-corte-a/contracts/api-automacao-governada-v1.yaml",
);
const MATRIZ = join(
  RAIZ,
  "specs/0042-automacao-governada-corte-a/contracts/permission-matrix.md",
);
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

const contrato = readFileSync(CONTRATO, "utf8");
const rotas = lerRotas(contrato);
const celulasInc5 = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
const celulas = new Set([...celulasInc5, ...celulasPublicadas]);

const ACAO_AUTOMACAO = /^automation\.plan\.[a-z_]+$/;

/** Campos proibidos no schema PlanPreview (SC-084). */
const PROIBIDOS_PREVIEW = [
  "password",
  "passwd",
  "senha",
  "secret",
  "secret_value",
  "credential",
  "credential_value",
  "token",
  "token_value",
  "private_key",
  "privatekey",
  "api_key",
  "apikey",
  "community_string",
  "passphrase",
  "plaintext",
];

const PERMITIDOS_PREVIEW = ["preview_hash"];

const lerCamposPreview = (texto: string): string[] => {
  const inicio = texto.indexOf("PlanPreview:");
  const fim = texto.indexOf("\n    ErrorResponse:", inicio);
  const trecho = inicio >= 0 ? texto.slice(inicio, fim > inicio ? fim : undefined) : "";
  const campos: string[] = [];
  for (const linha of trecho.split("\n")) {
    const m = /^\s{2,}([a-z][a-z0-9_]*):/i.exec(linha);
    if (m && !linha.trim().startsWith("#")) campos.push(m[1]!);
  }
  return campos;
};

describe("paridade rota ↔ matriz de permissão (Incremento 5 — Automação Governada)", () => {
  it("o parser encontra as rotas do contrato 5A", () => {
    expect(rotas.size).toBeGreaterThanOrEqual(5);
    expect([...rotas.keys()]).toContain("/api/automacao/planos");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}/preview");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}/aprovar");
  });

  it("o parser encontra as células da matriz 5A", () => {
    expect(celulasInc5).toContain("automation.plan.read");
    expect(celulasInc5).toContain("automation.plan.create");
    expect(celulasInc5).toContain("automation.plan.preview");
    expect(celulasInc5).toContain("automation.plan.confirm_awareness");
    expect(celulasInc5).toContain("automation.plan.approve");
    expect(celulasInc5).toContain("automation.plan.reject");
    expect(celulasInc5).toContain("automation.plan.cancel");
  });

  it("toda rota declara permissão", () => {
    const sem = [...rotas.values()].filter((r) => r.permissoes.size === 0).map((r) => r.caminho);
    expect(sem, `rotas sem permissão: ${sem.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada por rota tem célula na matriz", () => {
    const orfas: string[] = [];
    for (const rota of rotas.values()) {
      for (const acao of rota.permissoes) {
        if (!celulas.has(acao)) orfas.push(`${rota.caminho} → ${acao}`);
      }
    }
    expect(orfas, `rotas com permissão fora da matriz: ${orfas.join(", ")}`).toEqual([]);
  });

  it("toda célula automation.plan.* da matriz 5A tem rota que a cite", () => {
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulasInc5].filter((a) => ACAO_AUTOMACAO.test(a) && !citadas.has(a));
    expect(semRota, `células Inc5 sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada é ação conhecida pelo motor", () => {
    const conhecidas = new Set<string>(ACTIONS);
    const desconhecidas = [...rotas.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !conhecidas.has(a));
    expect(desconhecidas, `ausentes de ACTIONS: ${desconhecidas.join(", ")}`).toEqual([]);
  });

  it("POST /api/automacao/planos declara automation.plan.create", () => {
    const rota = rotas.get("/api/automacao/planos");
    expect(rota?.permissoes.has("automation.plan.create")).toBe(true);
  });

  it("preview declara automation.plan.preview", () => {
    const rota = rotas.get("/api/automacao/planos/{id}/preview");
    expect(rota?.permissoes.has("automation.plan.preview")).toBe(true);
  });

  it("submeter reutiliza automation.plan.create", () => {
    const rota = rotas.get("/api/automacao/planos/{id}/submeter");
    expect(rota?.permissoes.has("automation.plan.create")).toBe(true);
  });
});

describe("SC-084 — preview sem campo de segredo no contrato", () => {
  const campos = lerCamposPreview(contrato);

  it("o parser encontrou campos em PlanPreview", () => {
    expect(campos.length, "PlanPreview sem campos lidos").toBeGreaterThan(3);
  });

  it("PlanPreview não declara campo password/secret/token/credential (SC-084)", () => {
    const suspeitos = campos.filter(
      (c) =>
        PROIBIDOS_PREVIEW.some((p) => c.toLowerCase().includes(p)) &&
        !PERMITIDOS_PREVIEW.includes(c),
    );
    expect(suspeitos, `campos suspeitos em PlanPreview: ${suspeitos.join(", ")}`).toEqual([]);
  });
});

describe("B-023/B-024 — códigos de erro no contrato", () => {
  it("ErrorResponse inclui auto_aprovacao_negada e preview_hash_divergente", () => {
    const inicio = contrato.indexOf("ErrorResponse:");
    expect(inicio).toBeGreaterThanOrEqual(0);
    const trecho = contrato.slice(inicio, inicio + 1200);
    expect(trecho).toMatch(/auto_aprovacao_negada/);
    expect(trecho).toMatch(/preview_hash_divergente/);
  });

  it("PlanStatus inclui os status pós-aprovação que o GET já devolve", () => {
    const inicio = contrato.indexOf("    PlanStatus:");
    const fim = contrato.indexOf("    PlanConflict:", inicio);
    const bloco = contrato.slice(inicio, fim);
    for (const status of [
      "rascunho",
      "aguardando_aprovacao",
      "requer_revisao",
      "aprovado",
      "reprovado",
      "expirado",
      "cancelado",
      "em_execucao",
      "executado",
      "executado_parcial",
      "falhou",
      "pos_checagem_falhou",
      "cancelado_execucao",
    ]) {
      expect(bloco).toMatch(new RegExp(`- ${status}\\b`));
    }
  });
});

describe("o gate do Incremento 5A reprova de fato", () => {
  const contratoOriginal = readFileSync(CONTRATO, "utf8");
  const matrizOriginal = readFileSync(MATRIZ, "utf8");

  it("reprova rota órfã", () => {
    const mutado = contratoOriginal.replace(
      "  /api/automacao/planos/{id}/aprovar:",
      "  /api/fantasma-5:\n    get:\n      description: |\n        Permissão: fantasma.approve.\n  /api/automacao/planos/{id}/aprovar:",
    );
    const orfas = [...lerRotas(mutado).values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !celulas.has(a));
    expect(orfas).toContain("fantasma.approve");
  });

  it("reprova célula órfã", () => {
    const mutado = `${matrizOriginal}\n| \`fantasma.automacao\` — sem rota | ✔ | — | — | — | — |\n`;
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...lerCelulas(mutado)].filter((a) => !citadas.has(a));
    expect(semRota).toContain("fantasma.automacao");
  });
});

describe("ADR-0039 C — sod_policy read-only no contrato v3", () => {
  const CONTRATO_V3 = join(
    RAIZ,
    "specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml",
  );
  const DELTA_0045 = join(
    RAIZ,
    "specs/0045-piloto-lab-routeros-vlan/contracts/api-automacao-governada-v3-routeros-delta.md",
  );
  const yamlV3 = readFileSync(CONTRATO_V3, "utf8");
  const delta = readFileSync(DELTA_0045, "utf8");

  it("OpenAPI v3 declara AutomationPlan.sod_policy enum lab_rbac|strict readOnly", () => {
    expect(yamlV3).toMatch(/AutomationPlan:/);
    expect(yamlV3).toMatch(/sod_policy:/);
    expect(yamlV3).toMatch(/enum:\s*\[\s*lab_rbac,\s*strict\s*\]/);
    expect(yamlV3).toMatch(/readOnly:\s*true/);
  });

  it("delta 0045 documenta sod_policy lab_rbac|strict (sem rota nova)", () => {
    expect(delta).toMatch(/sod_policy/);
    expect(delta).toMatch(/lab_rbac/);
    expect(delta).toMatch(/strict/);
  });
});
