/**
 * Certifica o migrador oficial (`db/migrate.ts`) num PostgreSQL efêmero.
 * Não usa o volume do Compose.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(import.meta.dirname, "../../../../db/migrations");
const WEB = join(import.meta.dirname, "../..");

function migrar(port: number, extra: Record<string, string> = {}) {
  const env = { ...process.env };
  delete env.OWNER_URL;
  delete env.DATABASE_URL;
  return spawnSync("pnpm", ["exec", "tsx", "../../db/migrate.ts"], {
    cwd: WEB,
    env: {
      ...env,
      // Mesmo contrato do script `db:migrate`: o arquivo vive em `db/`, a
      // dependência `postgres` em `apps/web/node_modules`.
      NODE_PATH: join(WEB, "node_modules"),
      PGPASSWORD: "boot",
      PGUSER: "netops_boot",
      PGHOST: "127.0.0.1",
      PGPORT: String(port),
      PGDATABASE: "netops",
      ...extra,
    },
    encoding: "utf8",
  });
}

describe("migrador oficial em banco efêmero", () => {
  it(
    "aplica, reexecuta sem efeito, recusa checksum divergente e sobe da 0054 para a 0055",
    async () => {
      const container = await new PostgreSqlContainer("postgres:16-alpine")
        .withDatabase("netops")
        .withUsername("netops_boot")
        .withPassword("boot")
        .start();
      const port = container.getMappedPort(5432);
      const boot = postgres(container.getConnectionUri(), { max: 1, onnotice: () => {} });
      const parcial = mkdtempSync(join(tmpdir(), "netops-mig-"));
      try {
        const primeira = migrar(port);
        expect(primeira.status, primeira.stderr).toBe(0);
        expect(primeira.stdout).toContain("✔ 0055_f2_cml_write_binding_state.sql");

        const segunda = migrar(port);
        expect(segunda.status, segunda.stderr).toBe(0);
        expect(segunda.stdout).toContain("0 migração(ões) aplicada(s)");
        expect(segunda.stdout).not.toContain("✔ ");

        const arquivos = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql"));
        const ledger = await boot<{ n: number }[]>`
          SELECT count(*)::int AS n FROM schema_migrations
          WHERE conteudo_sha256 IS NOT NULL AND length(conteudo_sha256) = 64
        `;
        expect(ledger[0]?.n).toBe(arquivos.length);

        const rls = await boot<{ relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`
          SELECT c.relrowsecurity, c.relforcerowsecurity
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public'
             AND c.relname = 'automation_f2_cml_iosxe_write_session'
        `;
        expect(rls[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });

        const grants = await boot<{ privilege_type: string }[]>`
          SELECT privilege_type
            FROM information_schema.role_table_grants
           WHERE grantee = 'netops_app'
             AND table_name = 'automation_f2_cml_iosxe_write_session'
        `;
        expect(grants.map((g) => g.privilege_type)).not.toContain("DELETE");

        const indice = await boot<{ indexdef: string }[]>`
          SELECT indexdef FROM pg_indexes
           WHERE indexname = 'automation_f2_cml_iosxe_write_session_one_active_device'
        `;
        expect(indice[0]?.indexdef ?? "").toContain("UNIQUE");

        const catalogo = await boot<{ relrowsecurity: boolean }[]>`
          SELECT c.relrowsecurity
            FROM pg_class c
           WHERE c.relname = 'automation_playbook'
        `;
        expect(catalogo[0]?.relrowsecurity).toBe(true);
        const hash = await boot<{ column_name: string }[]>`
          SELECT column_name FROM information_schema.columns
           WHERE table_name = 'automation_playbook' AND column_name = 'content_hash'
        `;
        expect(hash).toHaveLength(1);

        await boot`
          UPDATE schema_migrations
             SET conteudo_sha256 = '0'
           WHERE versao = '0001_base.sql'
        `;
        const divergente = migrar(port);
        expect(divergente.status).toBe(1);
        expect(`${divergente.stderr}`).toContain("0001_base.sql");
        expect(`${divergente.stderr}`).toContain("divergiu do checksum");

        await boot`CREATE DATABASE netops_up`;
        for (const arquivo of arquivos) {
          if (arquivo.startsWith("0055_")) continue;
          symlinkSync(join(MIGRATIONS, arquivo), join(parcial, arquivo));
        }
        const base = migrar(port, {
          PGDATABASE: "netops_up",
          NETOPS_MIGRATIONS_DIR: parcial,
        });
        expect(base.status, base.stderr).toBe(0);

        const upAntes = postgres(container.getConnectionUri().replace(/\/netops$/, "/netops_up"), {
          max: 1,
          onnotice: () => {},
        });
        const antes = await upAntes<{ n: number }[]>`
          SELECT count(*)::int AS n
            FROM information_schema.columns
           WHERE table_name = 'automation_f2_cml_iosxe_write_session'
             AND column_name = 'binding_state'
        `;
        await upAntes.end();
        expect(antes[0]?.n).toBe(0);

        const upgrade = migrar(port, { PGDATABASE: "netops_up" });
        expect(upgrade.status, upgrade.stderr).toBe(0);
        expect(upgrade.stdout).toContain("✔ 0055_f2_cml_write_binding_state.sql");
        expect(upgrade.stdout).toContain("· 0054_");

        const up = postgres(container.getConnectionUri().replace(/\/netops$/, "/netops_up"), {
          max: 1,
          onnotice: () => {},
        });
        try {
          const coluna = await up<{ column_default: string | null }[]>`
            SELECT column_default
              FROM information_schema.columns
             WHERE table_name = 'automation_f2_cml_iosxe_write_session'
               AND column_name = 'binding_state'
          `;
          expect(coluna[0]?.column_default ?? "").toContain("nenhum");
        } finally {
          await up.end();
        }

        const deNovo = migrar(port, { PGDATABASE: "netops_up" });
        expect(deNovo.status, deNovo.stderr).toBe(0);
        expect(deNovo.stdout).toContain("0 migração(ões) aplicada(s)");

        await boot`CREATE DATABASE netops_56`;
        const parcial56 = mkdtempSync(join(tmpdir(), "netops-mig56-"));
        try {
          for (const arquivo of arquivos) {
            if (arquivo.startsWith("0056_")) continue;
            symlinkSync(join(MIGRATIONS, arquivo), join(parcial56, arquivo));
          }
          const base56 = migrar(port, {
            PGDATABASE: "netops_56",
            NETOPS_MIGRATIONS_DIR: parcial56,
          });
          expect(base56.status, base56.stderr).toBe(0);
          const so56 = migrar(port, { PGDATABASE: "netops_56" });
          expect(so56.status, so56.stderr).toBe(0);
          expect(so56.stdout).toContain("✔ 0056_f2_fortios_one_active_session.sql");
          expect(so56.stdout).toContain("· 0055_");
          const idx = postgres(container.getConnectionUri().replace(/\/netops$/, "/netops_56"), {
            max: 1,
            onnotice: () => {},
          });
          try {
            const indice = await idx<{ indexdef: string }[]>`
              SELECT indexdef FROM pg_indexes
               WHERE indexname = 'automation_f2_fortios_write_session_one_active_device'`;
            expect(indice[0]?.indexdef ?? "").toContain("UNIQUE");
            expect(indice[0]?.indexdef ?? "").toContain("ativa");
          } finally {
            await idx.end();
          }
        } finally {
          rmSync(parcial56, { recursive: true, force: true });
        }
      } finally {
        rmSync(parcial, { recursive: true, force: true });
        await boot.end();
        await container.stop();
      }
    },
    180_000,
  );
});
