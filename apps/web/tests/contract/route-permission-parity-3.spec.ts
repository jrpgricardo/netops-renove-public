import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";
import { lerRotas, lerCelulas } from "./route-permission-parity-2.spec.js";

/**
 * T5xx · Paridade rota ↔ matriz do Incremento 3A.
 *
 * Mesma lógica de `route-permission-parity-2.spec.ts`, aplicada às rotas de
 * reconciliação Nautobot e às ações novas da matriz 3A.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(RAIZ, "specs/003-reconciliacao-nautobot/contracts/product-api-v1-3.yaml");
const MATRIZ = join(RAIZ, "specs/003-reconciliacao-nautobot/contracts/rbac-matrix-3.md");
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

const rotas = lerRotas(readFileSync(CONTRATO, "utf8"));
const celulasInc3 = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
const celulas = new Set([...celulasInc3, ...celulasPublicadas]);

/** Domínio interno — auditado, sem rota HTTP dedicada (notas da matriz 3A). */
const SEM_ROTA_HTTP = new Set(["device.reconcile"]);

describe("paridade rota ↔ matriz de permissão (Incremento 3A)", () => {
  it("o parser encontra as rotas do contrato 3A", () => {
    expect(rotas.size).toBeGreaterThanOrEqual(5);
    expect([...rotas.keys()]).toContain("/api/connectors/{id}/sync");
    expect([...rotas.keys()]).toContain("/api/sync-runs");
    expect([...rotas.keys()]).toContain("/api/devices/{id}/promote");
    expect([...rotas.keys()]).toContain("/api/reconciliation/candidates/{id}/resolve");
  });

  it("o parser encontra as células da matriz 3A", () => {
    expect(celulasInc3).toContain("connector.sync");
    expect(celulasInc3).toContain("sync.read");
    expect(celulasInc3).toContain("device.promote");
    expect(celulasInc3).toContain("reconciliation.candidate.resolve");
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

  it("toda célula da matriz do Incremento 3A tem rota que a cite", () => {
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulasInc3].filter((a) => !citadas.has(a) && !SEM_ROTA_HTTP.has(a));
    expect(semRota, `células Inc3 sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada é ação conhecida pelo motor", () => {
    const conhecidas = new Set<string>(ACTIONS);
    const desconhecidas = [...rotas.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !conhecidas.has(a));
    expect(desconhecidas, `ausentes de ACTIONS: ${desconhecidas.join(", ")}`).toEqual([]);
  });

  it("sync do conector declara connector.sync no POST", () => {
    const rota = rotas.get("/api/connectors/{id}/sync");
    expect(rota?.permissoes.has("connector.sync")).toBe(true);
  });

  it("promote declara device.promote", () => {
    const rota = rotas.get("/api/devices/{id}/promote");
    expect(rota?.permissoes.has("device.promote")).toBe(true);
  });
});

describe("o gate do Incremento 3A reprova de fato", () => {
  const contratoOriginal = readFileSync(CONTRATO, "utf8");
  const matrizOriginal = readFileSync(MATRIZ, "utf8");

  it("reprova rota órfã", () => {
    const mutado = contratoOriginal.replace(
      "  /api/connectors/{id}/sync:",
      "  /api/fantasma-3:\n    get:\n      description: |\n        Permissão: fantasma.sync.\n  /api/connectors/{id}/sync:",
    );
    const orfas = [...lerRotas(mutado).values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !celulas.has(a));
    expect(orfas).toContain("fantasma.sync");
  });

  it("reprova célula órfã", () => {
    const mutado = `${matrizOriginal}\n| \`fantasma.reconciliar\` — sem rota | ✔ | — | — | — | — |\n`;
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...lerCelulas(mutado)].filter((a) => !citadas.has(a));
    expect(semRota).toContain("fantasma.reconciliar");
  });
});
