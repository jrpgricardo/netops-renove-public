import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Diretório canônico de migrations do monorepo (a partir de apps/web). */
export function caminhoMigrations(webRoot: string): string {
  return join(webRoot, "../../db/migrations");
}

/**
 * Impressão digital das migrations SQL — invalida `.e2e-state.json` quando o
 * catálogo muda (ex.: 0050 `cml`) sem exigir limpeza manual do harness.
 */
export function fingerprintMigrations(migrationsDir: string): string {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const h = createHash("sha256");
  for (const f of files) {
    const st = statSync(join(migrationsDir, f));
    h.update(`${f}:${st.size}:${st.mtimeMs}\n`);
  }
  return h.digest("hex").slice(0, 16);
}

/**
 * Garante que o build de produção não está atrasado em relação a fontes F1
 * críticas — sintoma típico: painel Forti/CML ausente com DB já migrado.
 */
export function assertNextBuildAtualizado(webRoot: string, buildIdPath: string): void {
  const buildMtime = statSync(buildIdPath).mtimeMs;
  const criticos = [
    "lib/devices/f1-readiness.ts",
    "components/devices/f1-readiness-panel.tsx",
    "app/(org)/dispositivos/dispositivos-painel.tsx",
  ];
  const atrasados = criticos.filter((rel) => {
    try {
      return statSync(join(webRoot, rel)).mtimeMs > buildMtime;
    } catch {
      return false;
    }
  });
  if (atrasados.length > 0) {
    throw new Error(
      `E2E: .next desatualizado vs ${atrasados.join(", ")}. ` +
        "Rode `pnpm --filter web build` com DATABASE_URL/BAO_* de stub antes de playwright.",
    );
  }
}
