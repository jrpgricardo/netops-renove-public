import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";

/**
 * T473 · Paridade rota ↔ matriz do Incremento 2.
 *
 * Mesma lógica de `route-permission-parity.spec.ts` (1A.2), com parser que
 * aceita ações de três segmentos (`device.raw_output.read`,
 * `device.host_identity.confirm`).
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const CONTRATO = join(RAIZ, "specs/002-cadastro-validacao-dispositivos/contracts/product-api-v1-2.yaml");
const MATRIZ = join(RAIZ, "specs/002-cadastro-validacao-dispositivos/contracts/rbac-matrix-2.md");
/** Matriz publicada: ações herdadas (ex.: credential.rotate) vivem aqui. */
const MATRIZ_PUBLICADA = join(RAIZ, "packages/contracts/rbac-matrix.md");

type Rota = { caminho: string; permissoes: Set<string>; descricao: string };

const ACAO = /[a-z_]+(?:\.[a-z_]+)+/;

export function lerRotas(texto: string): Map<string, Rota> {
  const rotas = new Map<string, Rota>();
  let atual: Rota | undefined;

  for (const linha of texto.split("\n")) {
    const rota = /^ {2}(\/[A-Za-z0-9/{}._-]+):\s*$/.exec(linha);
    if (rota) {
      atual = { caminho: rota[1]!, permissoes: new Set(), descricao: "" };
      rotas.set(atual.caminho, atual);
      continue;
    }
    if (!atual) continue;
    atual.descricao += ` ${linha.trim()}`;
  }

  for (const rota of rotas.values()) {
    for (const m of rota.descricao.matchAll(new RegExp(`Permiss[ãa]o:\\s*(${ACAO.source})`, "g"))) {
      rota.permissoes.add(m[1]!);
    }
  }
  return rotas;
}

export function lerCelulas(texto: string): Set<string> {
  const acoes = new Set<string>();
  for (const linha of texto.split("\n")) {
    if (!linha.startsWith("|")) continue;
    const primeira = linha.split("|")[1] ?? "";
    const m = new RegExp(`\`(${ACAO.source})\``).exec(primeira);
    if (m) acoes.add(m[1]!);
  }
  return acoes;
}

const rotas = lerRotas(readFileSync(CONTRATO, "utf8"));
const celulasInc2 = lerCelulas(readFileSync(MATRIZ, "utf8"));
const celulasPublicadas = lerCelulas(readFileSync(MATRIZ_PUBLICADA, "utf8"));
/** União: rotas do Inc 2 podem citar ações de incrementos anteriores. */
const celulas = new Set([...celulasInc2, ...celulasPublicadas]);

describe("paridade rota ↔ matriz de permissão (Incremento 2)", () => {
  it("o parser encontra as rotas do contrato", () => {
    expect(rotas.size).toBeGreaterThanOrEqual(8);
    expect([...rotas.keys()]).toContain("/api/devices/{id}/confirm-host-identity");
    expect([...rotas.keys()]).toContain("/api/devices/{id}/validate");
  });

  it("o parser encontra as células da matriz", () => {
    expect(celulas).toContain("device.host_identity.confirm");
    expect(celulas).toContain("device.raw_output.read");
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

  it("toda célula da matriz do Incremento 2 tem rota que a cite", () => {
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulasInc2].filter((a) => !citadas.has(a));
    expect(semRota, `células Inc2 sem rota: ${semRota.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada é ação conhecida pelo motor", () => {
    const conhecidas = new Set<string>(ACTIONS);
    const desconhecidas = [...rotas.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !conhecidas.has(a));
    expect(desconhecidas, `ausentes de ACTIONS: ${desconhecidas.join(", ")}`).toEqual([]);
  });

  it("confirm-host-identity declara device.host_identity.confirm no POST", () => {
    const rota = rotas.get("/api/devices/{id}/confirm-host-identity");
    expect(rota?.permissoes.has("device.host_identity.confirm")).toBe(true);
    expect(rota?.permissoes.has("device.read")).toBe(true);
  });
});

describe("o gate do Incremento 2 reprova de fato", () => {
  const contratoOriginal = readFileSync(CONTRATO, "utf8");
  const matrizOriginal = readFileSync(MATRIZ, "utf8");

  it("reprova rota órfã", () => {
    const mutado = contratoOriginal.replace(
      "  /api/devices:",
      "  /api/fantasma-2:\n    get:\n      description: |\n        Permissão: fantasma.executar.\n  /api/devices:",
    );
    const orfas = [...lerRotas(mutado).values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !celulas.has(a));
    expect(orfas).toContain("fantasma.executar");
  });

  it("reprova célula órfã", () => {
    const mutado = `${matrizOriginal}\n| \`fantasma.gerenciar\` — sem rota | ✔ | — | — | — | — |\n`;
    const citadas = new Set([...rotas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...lerCelulas(mutado)].filter((a) => !citadas.has(a));
    expect(semRota).toContain("fantasma.gerenciar");
  });
});
