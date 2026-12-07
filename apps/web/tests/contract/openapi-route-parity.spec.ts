import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * B-009 residual: caminho publicado no contrato precisa ter route.ts.
 * O parser é o mesmo formato de indentação dos contratos deste repositório.
 */
const RAIZ = join(import.meta.dirname, "../../../..");

const CONTRATOS = [
  "packages/contracts/product-api-v1.yaml",
  "specs/001a2-endurecimento-fronteira/contracts/product-api-v1-1a2.yaml",
  "specs/001b-saude-conectores/contracts/product-api-v1-1b.yaml",
  "specs/002-cadastro-validacao-dispositivos/contracts/product-api-v1-2.yaml",
  "specs/003-reconciliacao-nautobot/contracts/product-api-v1-3.yaml",
  "specs/004-copiloto-consulta-diagnostico/contracts/product-api-v1-4.yaml",
  "specs/0041-hardening-producao-acesso/contracts/product-api-v1-41-auth.yaml",
  "specs/0042-automacao-governada-corte-a/contracts/api-automacao-governada-v1.yaml",
  "specs/0043-automacao-governada-corte-b/contracts/api-automacao-governada-v2.yaml",
  "specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml",
];

function caminhosApi(texto: string): string[] {
  return [...texto.matchAll(/^ {2}(\/api\/[A-Za-z0-9/{}._-]+):\s*$/gm)].map((m) => m[1]!);
}

function arquivoDaRota(caminho: string): string {
  const rel = caminho.replace(/^\//, "").replace(/\{([^}]+)\}/g, "[$1]");
  return join(RAIZ, "apps/web/app", rel, "route.ts");
}

describe("paridade caminho OpenAPI ↔ route.ts (B-009)", () => {
  it("todo caminho /api publicado tem arquivo de rota", () => {
    const faltando: string[] = [];
    for (const contrato of CONTRATOS) {
      const texto = readFileSync(join(RAIZ, contrato), "utf8");
      for (const caminho of caminhosApi(texto)) {
        const arquivo = arquivoDaRota(caminho);
        if (!existsSync(arquivo)) faltando.push(`${contrato} ${caminho}`);
      }
    }
    expect(faltando).toEqual([]);
  });
});
