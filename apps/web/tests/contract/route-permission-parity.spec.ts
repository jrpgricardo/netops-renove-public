import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "@netops/contracts";

/**
 * T114 · Paridade entre ROTAS publicadas e CÉLULAS da matriz (FR-009, FR-010).
 *
 * Uma rota sem célula é rota morta: o RBAC nega por padrão, então a
 * funcionalidade nasce inalcançável e ninguém descobre até alguém tentar usá-la.
 * Uma célula sem rota é o oposto — permissão que promete um caminho que não
 * existe, e que alguém pode conceder a um perfil achando que concedeu algo.
 *
 * As duas direções são verificadas. O contrato do 1A.2 é o alvo; uma célula
 * pode apontar para rota do 1A.1, porque o incremento ESTENDE rotas existentes
 * (`/api/retention-policies`, `/api/health/components`).
 *
 * Sem dependência de parser de YAML: os dois contratos são nossos, o formato é
 * estável, e acrescentar dependência exigiria ADR. O preço é que o parser
 * precisa ser provado — é o que fazem os testes de mutação no fim do arquivo.
 */
const RAIZ = join(import.meta.dirname, "../../../..");

const CONTRATOS = {
  "1a2": join(RAIZ, "specs/001a2-endurecimento-fronteira/contracts/product-api-v1-1a2.yaml"),
  "1a1": join(RAIZ, "packages/contracts/product-api-v1.yaml"),
} as const;

const MATRIZ_1A2 = join(RAIZ, "specs/001a2-endurecimento-fronteira/contracts/rbac-matrix-1a2.md");

export type Rota = { caminho: string; permissoes: Set<string>; descricao: string };

/**
 * Extrai `caminho -> ações citadas como "Permissão: x, y"`. Uma rota pode citar
 * mais de uma ação quando agrupa verbos (`/api/webhooks` cria e edita).
 */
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

  // A busca acontece sobre a descrição INTEIRA, não linha a linha: o YAML
  // quebra parágrafos onde couber, e `/api/retention-policies` tem "Permissão:"
  // no fim de uma linha e a ação no início da seguinte. Um parser que lesse
  // linha a linha diria que a rota não declara permissão — e diria com a
  // confiança de um teste verde.
  for (const rota of rotas.values()) {
    for (const m of rota.descricao.matchAll(/Permiss[ãa]o:\s*([a-z_]+\.[a-z_]+)/g)) {
      rota.permissoes.add(m[1]!);
    }
    // Uma rota pode citar mais de uma ação: `/api/retention-policies` lê e
    // escreve, e as duas células precisam encontrar caminho.
    for (const m of rota.descricao.matchAll(/Tamb[ée]m sob:\s*([a-z_]+\.[a-z_]+)/g)) {
      rota.permissoes.add(m[1]!);
    }
  }
  return rotas;
}

/** Extrai as ações que a matriz declara, uma por linha de tabela. */
export function lerCelulas(texto: string): Set<string> {
  const acoes = new Set<string>();
  for (const linha of texto.split("\n")) {
    if (!linha.startsWith("|")) continue;
    const primeira = linha.split("|")[1] ?? "";
    const m = /`([a-z_]+\.[a-z_]+)`/.exec(primeira);
    if (m) acoes.add(m[1]!);
  }
  return acoes;
}

const rotas1a2 = lerRotas(readFileSync(CONTRATOS["1a2"], "utf8"));
const rotas1a1 = lerRotas(readFileSync(CONTRATOS["1a1"], "utf8"));
const celulas = lerCelulas(readFileSync(MATRIZ_1A2, "utf8"));

describe("paridade rota ↔ matriz de permissão (1A.2)", () => {
  it("o parser encontra as rotas do contrato — se falhar aqui, o resto é ilusão", () => {
    expect(rotas1a2.size).toBeGreaterThanOrEqual(8);
    expect([...rotas1a2.keys()]).toContain("/api/preflight");
    expect(rotas1a1.size).toBeGreaterThan(0);
  });

  it("o parser encontra as células da matriz", () => {
    expect(celulas.size).toBeGreaterThanOrEqual(7);
    expect(celulas).toContain("webhook.manage");
  });

  it("toda rota do 1A.2 declara uma permissão", () => {
    const semPermissao = [...rotas1a2.values()]
      .filter((r) => r.permissoes.size === 0)
      .map((r) => r.caminho);
    expect(semPermissao, `rotas sem permissão declarada: ${semPermissao.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada por rota tem célula na matriz", () => {
    const orfas: string[] = [];
    for (const rota of rotas1a2.values()) {
      for (const acao of rota.permissoes) {
        if (!celulas.has(acao)) orfas.push(`${rota.caminho} → ${acao}`);
      }
    }
    // Rota morta: o RBAC nega por padrão e a funcionalidade nasce inalcançável.
    expect(orfas, `rotas com permissão fora da matriz: ${orfas.join(", ")}`).toEqual([]);
  });

  it("toda célula da matriz tem rota em um dos dois contratos", () => {
    const todas = new Map([...rotas1a1, ...rotas1a2]);
    const citadas = new Set([...todas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulas].filter((a) => !citadas.has(a));
    expect(semRota, `células sem rota em nenhum contrato: ${semRota.join(", ")}`).toEqual([]);
  });

  it("toda permissão citada é ação conhecida pelo motor de RBAC", () => {
    const conhecidas = new Set<string>(ACTIONS);
    const desconhecidas = [...rotas1a2.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !conhecidas.has(a));
    expect(desconhecidas, `citadas no contrato e ausentes de ACTIONS: ${desconhecidas.join(", ")}`)
      .toEqual([]);
  });
});

/**
 * Testes de MUTAÇÃO. Um gate que nunca reprovou não foi verificado: se o parser
 * errasse e devolvesse conjuntos vazios, todas as asserções acima passariam por
 * vacuidade. Aqui o defeito é introduzido de propósito e a reprovação é exigida.
 */
describe("o gate reprova de fato", () => {
  const contratoOriginal = readFileSync(CONTRATOS["1a2"], "utf8");
  const matrizOriginal = readFileSync(MATRIZ_1A2, "utf8");

  it("reprova ROTA ÓRFÃ: permissão que a matriz não declara", () => {
    const mutado = contratoOriginal.replace(
      "  /api/preflight:",
      "  /api/rota-fantasma:\n    get:\n      description: |\n        Permissão: fantasma.executar.\n  /api/preflight:",
    );
    const rotas = lerRotas(mutado);
    expect(rotas.has("/api/rota-fantasma")).toBe(true);

    const orfas = [...rotas.values()]
      .flatMap((r) => [...r.permissoes])
      .filter((a) => !celulas.has(a));
    expect(orfas).toContain("fantasma.executar");
  });

  it("reprova CÉLULA ÓRFÃ: permissão na matriz sem rota que a cite", () => {
    const mutado = `${matrizOriginal}\n| \`fantasma.gerenciar\` — sem rota | ✔ | — | — | — | — |\n`;
    const celulasMutadas = lerCelulas(mutado);
    expect(celulasMutadas).toContain("fantasma.gerenciar");

    const todas = new Map([...rotas1a1, ...rotas1a2]);
    const citadas = new Set([...todas.values()].flatMap((r) => [...r.permissoes]));
    const semRota = [...celulasMutadas].filter((a) => !citadas.has(a));
    expect(semRota).toContain("fantasma.gerenciar");
  });

  it("reprova ROTA SEM PERMISSÃO declarada", () => {
    const mutado = contratoOriginal.replace(
      "  /api/alerts:",
      "  /api/muda:\n    get:\n      summary: rota que não diz sob qual permissão vive\n  /api/alerts:",
    );
    const rotas = lerRotas(mutado);
    const semPermissao = [...rotas.values()].filter((r) => r.permissoes.size === 0);
    expect(semPermissao.map((r) => r.caminho)).toContain("/api/muda");
  });
});
