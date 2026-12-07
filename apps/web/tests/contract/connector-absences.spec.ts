import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { MATRIX } from "@netops/contracts";

/**
 * T316 / T506 · O que NÃO existe vs o que o incremento publicou.
 *
 * Incremento 1B proibia sync. Incremento 3A publica `connectors/[id]/sync`
 * com `connector.sync` — read-only Nautobot (ADR-0022). Este arquivo continua
 * sendo gate: rotas de importação, backup e push de configuração seguem
 * proibidas até aprovação explícita.
 */
describe("ausências e rotas publicadas de conector", () => {
  const raizApi = join(process.cwd(), "app/api");

  const rotas = (() => {
    const encontradas: string[] = [];
    const varrer = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) { varrer(caminho); continue; }
        if (nome === "route.ts") {
          encontradas.push(caminho.slice(raizApi.length + 1).replace(/\/route\.ts$/, ""));
        }
      }
    };
    varrer(raizApi);
    return encontradas;
  })();

  const PROIBIDAS = [
    "import", "backup", "config-push", "provision", "deploy",
  ];

  it("nenhuma rota de importação, backup ou envio de configuração", () => {
    const suspeitas = rotas.filter((r) =>
      PROIBIDAS.some((p) => r.toLowerCase().includes(p)),
    );
    expect(suspeitas).toEqual([]);
  });

  it("nenhuma AÇÃO da matriz autoriza escrita no sistema do cliente", () => {
    const acoes = Object.keys(MATRIX);
    const suspeitas = acoes.filter((a) =>
      PROIBIDAS.some((p) => a.toLowerCase().includes(p)),
    );
    expect(suspeitas).toEqual([]);
  });

  it("o worker faz UMA leitura por verificação, e nenhum método de escrita", () => {
    const check = readFileSync(
      join(process.cwd(), "../../apps/worker/netops_worker/connectors/check.py"),
      "utf8",
    );
    for (const escrita of ["\\.post\\(", "\\.put\\(", "\\.patch\\(", "\\.delete\\("]) {
      expect(check).not.toMatch(new RegExp(escrita));
    }
    expect(check).toMatch(/\.get\(/);
  });

  it("as rotas de conector expostas são EXATAMENTE as declaradas", () => {
    const deConector = rotas.filter((r) => r.startsWith("connectors")).sort();
    expect(deConector).toEqual([
      "connectors",
      "connectors/[id]",
      "connectors/[id]/archive",
      "connectors/[id]/check",
      "connectors/[id]/sync",
    ]);
  });

  it("as seis ações de conector estão na matriz, e só elas", () => {
    const deConector = Object.keys(MATRIX).filter((a) => a.startsWith("connector.")).sort();
    expect(deConector).toEqual([
      "connector.archive",
      "connector.check",
      "connector.create",
      "connector.read",
      "connector.sync",
      "connector.update",
    ]);
  });

  it("`connector.check` NÃO é herdada de `connector.read`", () => {
    const leitura = MATRIX["connector.read" as keyof typeof MATRIX] as ReadonlySet<string>;
    const verificacao = MATRIX["connector.check" as keyof typeof MATRIX] as ReadonlySet<string>;
    expect(leitura.has("gestor")).toBe(true);
    expect(verificacao.has("gestor")).toBe(false);
  });

  it("`connector.sync` NÃO é herdada de `connector.read`", () => {
    const leitura = MATRIX["connector.read" as keyof typeof MATRIX] as ReadonlySet<string>;
    const sync = MATRIX["connector.sync" as keyof typeof MATRIX] as ReadonlySet<string>;
    expect(leitura.has("gestor")).toBe(true);
    expect(sync.has("gestor")).toBe(false);
    expect(sync.has("engenheiro")).toBe(true);
  });
});
