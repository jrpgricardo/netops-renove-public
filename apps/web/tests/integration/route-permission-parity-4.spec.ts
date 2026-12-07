import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";
import { lerRotas, lerCelulas } from "../contract/route-permission-parity-2.spec.js";

/**
 * T610 · Paridade rota ↔ matriz do Incremento 4 (Copiloto).
 *
 * Mesma lógica de `route-permission-parity-2.spec.ts` e
 * `route-permission-parity-3.spec.ts`, aplicada às rotas do Copiloto e às
 * ações `copilot.query` / `copilot.conversation.read`. Roda contra os
 * ARTEFATOS DE CONTRATO (`product-api-v1-4.yaml`, `rbac-matrix-4.md`), que já
 * existem — não depende de `app/api/copilot/*` nem de `lib/copilot/*`
 * estarem implementados (Bloco 4/5 de `tasks.md`).
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(RAIZ, "specs/004-copiloto-consulta-diagnostico/contracts/product-api-v1-4.yaml");
const MATRIZ = join(RAIZ, "specs/004-copiloto-consulta-diagnostico/contracts/rbac-matrix-4.md");
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

const rotas = lerRotas(readFileSync(CONTRATO, "utf8"));
const celulasInc4 = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
const celulas = new Set([...celulasInc4, ...celulasPublicadas]);

describe("paridade rota ↔ matriz de permissão (Incremento 4 — Copiloto)", () => {
  it("o parser encontra as rotas do contrato 4", () => {
    expect(rotas.size).toBeGreaterThanOrEqual(3);
    expect([...rotas.keys()]).toContain("/api/copilot/query");
    expect([...rotas.keys()]).toContain("/api/copilot/conversations");
    expect([...rotas.keys()]).toContain("/api/copilot/conversations/{id}");
  });

  it("o parser encontra as células da matriz 4", () => {
    expect(celulasInc4).toContain("copilot.query");
    expect(celulasInc4).toContain("copilot.conversation.read");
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

  it("toda célula da matriz do Incremento 4 tem rota que a cite", () => {
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulasInc4].filter((a) => !citadas.has(a));
    expect(semRota, `células Inc4 sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada é ação conhecida pelo motor", () => {
    const conhecidas = new Set<string>(ACTIONS);
    const desconhecidas = [...rotas.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !conhecidas.has(a));
    expect(desconhecidas, `ausentes de ACTIONS: ${desconhecidas.join(", ")}`).toEqual([]);
  });

  it("POST /api/copilot/query declara copilot.query", () => {
    const rota = rotas.get("/api/copilot/query");
    expect(rota?.permissoes.has("copilot.query")).toBe(true);
  });

  it("as duas rotas de conversas declaram copilot.conversation.read", () => {
    for (const caminho of ["/api/copilot/conversations", "/api/copilot/conversations/{id}"]) {
      const rota = rotas.get(caminho);
      expect(rota?.permissoes.has("copilot.conversation.read"), caminho).toBe(true);
    }
  });

  it("nenhuma rota do Copiloto declara ação mutável (FR-019, ADR-0023)", () => {
    const mutaveis = /\.(create|update|archive|revoke|rotate|sync|validate|promote|resolve|declare|manage)\b/;
    for (const rota of rotas.values()) {
      for (const acao of rota.permissoes) {
        expect(mutaveis.test(acao), `${rota.caminho} → ${acao} parece mutável`).toBe(false);
      }
    }
  });
});

describe("o gate do Incremento 4 reprova de fato", () => {
  const contratoOriginal = readFileSync(CONTRATO, "utf8");
  const matrizOriginal = readFileSync(MATRIZ, "utf8");

  it("reprova rota órfã", () => {
    const mutado = contratoOriginal.replace(
      "  /api/copilot/query:",
      "  /api/fantasma-4:\n    get:\n      description: |\n        Permissão: fantasma.copilotar.\n  /api/copilot/query:",
    );
    const orfas = [...lerRotas(mutado).values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !celulas.has(a));
    expect(orfas).toContain("fantasma.copilotar");
  });

  it("reprova célula órfã", () => {
    const mutado = `${matrizOriginal}\n| \`fantasma.copilot.mutate\` — sem rota | ✔ | — | — | — | — |\n`;
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...lerCelulas(mutado)].filter((a) => !citadas.has(a));
    expect(semRota).toContain("fantasma.copilot.mutate");
  });
});
