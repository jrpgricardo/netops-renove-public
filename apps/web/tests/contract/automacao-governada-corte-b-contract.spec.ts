import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";
import { lerRotas, lerCelulas } from "./route-permission-parity-2.spec.js";

/**
 * T927 · Paridade rota ↔ matriz do Incremento 5 / Corte B (W5+W6).
 * Callback interno App Router entregue em W6; rotas de produto `executar`/UI = W7.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(
  RAIZ,
  "specs/0043-automacao-governada-corte-b/contracts/api-automacao-governada-v2.yaml",
);
const MATRIZ = join(
  RAIZ,
  "specs/0043-automacao-governada-corte-b/contracts/permission-matrix.md",
);
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

const rotas = lerRotas(readFileSync(CONTRATO, "utf8"));
const celulasInc = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
const celulas = new Set([...celulasInc, ...celulasPublicadas]);

const ACAO_CORTE_B =
  /^automation\.(catalog|execution|window|vendor_limit)\.[a-z_]+$|^automation\.plan\.execute$/;

describe("paridade rota ↔ matriz (Incremento 5 — Corte B / W5)", () => {
  it("GET de execuções documenta o filtro opcional por plano", () => {
    const raw = readFileSync(CONTRATO, "utf8");
    const inicio = raw.indexOf("  /api/automacao/execucoes:");
    const fim = raw.indexOf("  /api/automacao/execucoes/{id}:");
    const trecho = raw.slice(inicio, fim);
    expect(trecho).toContain("plan_id");
    expect(trecho).toContain("papel");
    expect(trecho).toContain("enum: [ida]");
    expect(trecho).toContain("automation.execution.read");
  });

  it("o parser encontra as rotas do contrato v2", () => {
    expect(rotas.size).toBeGreaterThanOrEqual(8);
    expect([...rotas.keys()]).toContain("/api/automacao/catalogo/playbooks");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}/executar");
    expect([...rotas.keys()]).toContain("/api/automacao/execucoes/{id}/rollback");
  });

  it("matriz 0043 e publicada contêm as 10 ações Corte B", () => {
    for (const acao of [
      "automation.catalog.read",
      "automation.catalog.publish",
      "automation.plan.execute",
      "automation.execution.read",
      "automation.execution.cancel",
      "automation.execution.rollback",
      "automation.window.read",
      "automation.window.manage",
      "automation.vendor_limit.read",
      "automation.vendor_limit.manage",
    ]) {
      expect(celulasInc.has(acao), `0043: ${acao}`).toBe(true);
      expect(celulasPublicadas.has(acao), `publicada: ${acao}`).toBe(true);
      expect(ACTIONS.includes(acao as (typeof ACTIONS)[number]), `ACTIONS: ${acao}`).toBe(true);
    }
  });

  it("toda rota de usuário declara permissão (callback interno isento)", () => {
    const sem = [...rotas.values()]
      .filter((r) => !r.caminho.includes("/internal/") && r.permissoes.size === 0)
      .map((r) => r.caminho);
    expect(sem, `rotas sem permissão: ${sem.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada por rota tem célula na matriz", () => {
    const orfas: string[] = [];
    for (const rota of rotas.values()) {
      if (rota.caminho.includes("/internal/")) continue;
      for (const acao of rota.permissoes) {
        if (!celulas.has(acao)) orfas.push(`${rota.caminho} → ${acao}`);
      }
    }
    expect(orfas, `fora da matriz: ${orfas.join(", ")}`).toEqual([]);
  });

  it("toda célula Corte B da matriz 0043 tem rota que a cite", () => {
    const citadas = new Set(
      [...rotas.values()].flatMap((r) => [...r.permissoes]),
    );
    const semRota = [...celulasInc].filter((a) => ACAO_CORTE_B.test(a) && !citadas.has(a));
    expect(semRota, `células sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("matriz 0043 não contém células ? em tabelas", () => {
    const raw = readFileSync(MATRIZ, "utf8");
    const celulasDuvidosas = raw
      .split("\n")
      .filter((l) => l.startsWith("|"))
      .filter((l) => /\|\s*\?\s*\|/.test(l) || /\|\s*`\?`\s*\|/.test(l));
    expect(celulasDuvidosas, celulasDuvidosas.join("\n")).toEqual([]);
  });

  it("piloto D-5-B-06 está documentado", () => {
    const raw = `${readFileSync(CONTRATO, "utf8")}\n${readFileSync(MATRIZ, "utf8")}`;
    expect(raw).toMatch(/cisco_ios_xe/);
    expect(raw).toMatch(/fortios/);
    expect(raw).toMatch(/vlan/);
    expect(raw).toMatch(/firewall_policy/);
  });

  it("callback interno (W6), rota executar (W7), rollback e limites (W8) App Router existem", () => {
    const callback = join(
      RAIZ,
      "apps/web/app/api/internal/automacao/awx/callback/route.ts",
    );
    const executar = join(
      RAIZ,
      "apps/web/app/api/automacao/planos/[id]/executar/route.ts",
    );
    const rollback = join(
      RAIZ,
      "apps/web/app/api/automacao/execucoes/[id]/rollback/route.ts",
    );
    const limites = join(
      RAIZ,
      "apps/web/app/api/automacao/limites-escrita/route.ts",
    );
    expect(existsSync(callback)).toBe(true);
    expect(existsSync(executar)).toBe(true);
    expect(existsSync(rollback)).toBe(true);
    expect(existsSync(limites)).toBe(true);
    expect(existsSync(join(
      RAIZ,
      "apps/web/app/api/automacao/catalogo/playbooks/[id]/route.ts",
    ))).toBe(true);
    expect([...rotas.keys()]).toContain("/api/automacao/catalogo/playbooks/{id}");
    expect([...rotas.keys()]).toContain("/api/automacao/planos/{id}/executar");
    expect([...rotas.keys()]).toContain("/api/internal/automacao/awx/callback");
    expect([...rotas.keys()]).toContain("/api/automacao/execucoes/{id}/rollback");
    expect([...rotas.keys()]).toContain("/api/automacao/limites-escrita");
  });
});
