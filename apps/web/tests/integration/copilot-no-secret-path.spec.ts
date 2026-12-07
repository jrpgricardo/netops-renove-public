import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * T615 · Varredura estática: o Copiloto não tem segundo caminho de segredo
 * (SR-004, SR-006, ADR-0023 "O que NÃO autoriza").
 *
 * Roda HOJE, mesmo com `lib/copilot/` e `app/api/copilot/` ainda inexistentes
 * (Bloco 4/5 de `tasks.md`): a varredura simplesmente não encontra arquivo
 * nenhum e passa vazia — o que importa é que ela passe a REPROVAR no exato
 * instante em que um desses arquivos nascer importando a ponte de segredo, o
 * cliente OpenBao ou qualquer atalho equivalente. Ausência não é o que se
 * prova aqui; a garantia é sobre o que aparecer depois.
 */
const ROOT = join(import.meta.dirname, "../..");
const IGNORAR = new Set(["node_modules", ".next", "dist", "coverage", ".git", "playwright-report"]);

function listarArquivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const varrer = (d: string) => {
    for (const nome of readdirSync(d)) {
      if (IGNORAR.has(nome)) continue;
      const caminho = join(d, nome);
      if (statSync(caminho).isDirectory()) {
        varrer(caminho);
        continue;
      }
      if (/\.(ts|tsx|mts|js)$/.test(nome)) out.push(caminho);
    }
  };
  varrer(dir);
  return out;
}

const ARQUIVOS_COPILOTO = [
  ...listarArquivos(join(ROOT, "lib/copilot")),
  ...listarArquivos(join(ROOT, "app/api/copilot")),
];

const PROIBIDOS: readonly [RegExp, string][] = [
  [/from\s+["'][^"']*connectors\/secret-bridge(\.js)?["']/, "ponte de segredo de conector (ADR-0016)"],
  [/from\s+["'][^"']*devices\/secret-bridge(\.js)?["']/, "ponte de segredo de dispositivo (ADR-0019)"],
  [/from\s+["'][^"']*automacao\/awx-secret-bridge(\.js)?["']/, "ponte de segredo de launch AWX (D-5-B-10)"],
  [/from\s+["'][^"']*lib\/vault\/client(\.js)?["']/, "cliente OpenBao (ADR-0023 'O que NÃO autoriza')"],
  [/\bBAO_ADDR\b|\bBAO_TOKEN\b/, "endereço/token de cofre lido diretamente"],
  [/resolverSegredoParaVerificacao|resolveSecretForVerification/, "função da ponte de segredo, por qualquer nome de import"],
  [/\bworker\b[^\n]{0,80}\bmtls\b|\bmtls\b[^\n]{0,80}\bworker\b/i, "chamada mTLS ao worker (ADR-0010)"],
];

describe("Copiloto sem segundo caminho de segredo (SR-004, SR-006)", () => {
  it("nenhum arquivo de lib/copilot ou app/api/copilot importa a ponte de segredo ou o cliente do cofre", () => {
    const achados: string[] = [];
    for (const arquivo of ARQUIVOS_COPILOTO) {
      const fonte = readFileSync(arquivo, "utf8");
      const relativo = arquivo.slice(ROOT.length + 1);
      for (const [padrao, descricao] of PROIBIDOS) {
        if (padrao.test(fonte)) achados.push(`${relativo}: ${descricao}`);
      }
    }
    expect(achados, achados.join("\n")).toEqual([]);
  });

  it("nenhum arquivo de lib/copilot importa lib/redis (segredo/cache de sessão) diretamente", () => {
    const achados: string[] = [];
    for (const arquivo of listarArquivos(join(ROOT, "lib/copilot"))) {
      const fonte = readFileSync(arquivo, "utf8");
      if (/from\s+["'][^"']*lib\/redis/.test(fonte)) {
        achados.push(arquivo.slice(ROOT.length + 1));
      }
    }
    expect(achados, achados.join("\n")).toEqual([]);
  });

  it("nenhum arquivo do Copiloto dispara rota mutável por HTTP interno (FR-019)", () => {
    const mutavel = /\bfetch\(.*\/api\/(devices|connectors|alerts)\/.*\/(validate|sync|promote|resolve|acknowledge)/i;
    const achados: string[] = [];
    for (const arquivo of ARQUIVOS_COPILOTO) {
      const fonte = readFileSync(arquivo, "utf8");
      if (mutavel.test(fonte)) achados.push(arquivo.slice(ROOT.length + 1));
    }
    expect(achados, achados.join("\n")).toEqual([]);
  });

  it("guarda de referência: o teste REPROVA de fato quando um caminho proibido aparece", () => {
    // Prova que a varredura não é vazia por engano de regex — sem isto, o
    // teste passaria vazio para sempre e ninguém notaria uma regra quebrada.
    // Montagem em runtime: o literal contigous que o gate
    // connector-secret-bridge.spec.ts varre NÃO pode aparecer neste arquivo
    // (nem em comentário), senão o falso positivo derruba o chamador único.
    const parte = "connectors/" + "secret-bridge.js";
    const fixtureProibida = "from " + JSON.stringify("../" + parte);
    const [padrao] = PROIBIDOS[0]!;
    expect(padrao.test(fixtureProibida)).toBe(true);
  });
});
