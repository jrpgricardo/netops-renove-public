/**
 * Aplicador de migrações (FR-001, SC-001).
 *
 * Roda sob `netops_owner`, o papel dono: as migrações criam esquema, políticas
 * de RLS e concessões, e o papel da aplicação não tem DDL — por construção, e é
 * assim que deve continuar. Por isso o script exige `OWNER_URL` e recusa
 * `DATABASE_URL`, que é a conexão da aplicação.
 *
 * O controle do que já foi aplicado vive em `schema_migrations`, na mesma
 * transação da migração que ele registra: uma migração que falha no meio não
 * deixa registro de sucesso. Cada linha guarda o SHA-256 do arquivo. Reexecução
 * com o mesmo conteúdo não reaplica SQL. Conteúdo diferente aborta, sem
 * reescrever o que já foi aplicado. Linha antiga sem checksum é selada uma vez
 * com o arquivo atual.
 *
 * Uso:
 *   OWNER_URL=postgres://netops_owner:...@host:5432/netops pnpm --filter web db:migrate
 *   PGPASSWORD=... PGUSER=netops_owner PGHOST=postgres pnpm --filter web db:migrate
 *   OWNER_URL=... pnpm --filter web db:migrate -- --baseline   # marca sem executar
 *
 * O pacote `postgres` vive em `apps/web/node_modules`. O script `db:migrate`
 * define `NODE_PATH=./node_modules`; abaixo também resolvemos a partir de
 * `apps/web/package.json` para `tsx db/migrate.ts` sem NODE_PATH.
 */
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  decidirReexecucao,
  prefixosDuplicados,
  sha256Texto,
} from "../apps/web/lib/db/migrate-ledger.ts";

const requireFromWeb = createRequire(join(import.meta.dirname, "../apps/web/package.json"));
const postgres = requireFromWeb("postgres") as typeof import("postgres").default;

const MIGRATIONS = process.env.NETOPS_MIGRATIONS_DIR ?? join(import.meta.dirname, "migrations");

async function main(): Promise<void> {
  const url = process.env.OWNER_URL;
  const pgPassword = process.env.PGPASSWORD;
  const pgUser = process.env.PGUSER;
  if (!url && !(pgPassword && pgUser)) {
    console.error(
      "OWNER_URL ou PGPASSWORD+PGUSER ausente. As migrações rodam sob o papel dono, não sob o papel da aplicação.",
    );
    process.exit(1);
  }

  const baseline = process.argv.includes("--baseline");
  const sql =
    pgPassword && pgUser
      ? postgres({
          host: process.env.PGHOST ?? "localhost",
          port: Number(process.env.PGPORT ?? 5432),
          user: pgUser,
          password: pgPassword,
          database: process.env.PGDATABASE ?? "netops",
          max: 1,
          onnotice: () => {},
        })
      : postgres(url!, { max: 1, onnotice: () => {} });

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        versao      text        PRIMARY KEY,
        aplicada_em timestamptz NOT NULL DEFAULT now()
      )
    `;
    await sql`
      ALTER TABLE schema_migrations
        ADD COLUMN IF NOT EXISTS conteudo_sha256 text
    `;

    const aplicadas = new Map(
      (
        await sql<{ versao: string; conteudo_sha256: string | null }[]>`
          SELECT versao, conteudo_sha256 FROM schema_migrations
        `
      ).map((r) => [r.versao, r.conteudo_sha256]),
    );

    const arquivos = readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const duplicados = prefixosDuplicados(arquivos);
    if (duplicados.length > 0) {
      throw new Error(
        `prefixo de migração duplicado: ${duplicados.join("; ")}. Nada foi aplicado.`,
      );
    }

    let executadas = 0;
    for (const arquivo of arquivos) {
      const texto = readFileSync(join(MIGRATIONS, arquivo), "utf8");
      const checksum = sha256Texto(texto);
      const acao = decidirReexecucao({
        aplicada: aplicadas.has(arquivo),
        checksumGuardado: aplicadas.get(arquivo) ?? null,
        checksumAtual: checksum,
      });
      if (acao === "divergiu") {
        throw new Error(
          `migração ${arquivo} divergiu do checksum registrado. O arquivo não foi reexecutado.`,
        );
      }
      if (acao === "pular") {
        console.log(`· ${arquivo} — já aplicada`);
        continue;
      }
      if (acao === "selar") {
        await sql`
          UPDATE schema_migrations
             SET conteudo_sha256 = ${checksum}
           WHERE versao = ${arquivo}
             AND conteudo_sha256 IS NULL
        `;
        console.log(`· ${arquivo} — checksum selado`);
        continue;
      }
      if (baseline) {
        await sql`
          INSERT INTO schema_migrations (versao, conteudo_sha256)
          VALUES (${arquivo}, ${checksum})
        `;
        console.log(`= ${arquivo} — marcada sem executar (--baseline)`);
        continue;
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(texto);
        await tx`
          INSERT INTO schema_migrations (versao, conteudo_sha256)
          VALUES (${arquivo}, ${checksum})
        `;
      });
      executadas += 1;
      console.log(`✔ ${arquivo}`);
    }

    console.log(
      baseline
        ? "Baseline registrada. Nenhuma migração foi executada."
        : `${executadas} migração(ões) aplicada(s); ${arquivos.length - executadas} já estavam.`,
    );
  } finally {
    await sql.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
