import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import postgres from "postgres";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(import.meta.dirname, "../../../../db/migrations");

export type Harness = {
  container: StartedPostgreSqlContainer;
  /** Conexão do papel da aplicação: sem BYPASSRLS, sem UPDATE/DELETE na trilha. */
  app: postgres.Sql;
  /**
   * Papel DONO das tabelas: **NOSUPERUSER e NOBYPASSRLS** (0018, B-016).
   *
   * Até 2026-08-30 este era o usuário do contêiner, que nasce superusuário e
   * **ignora RLS por completo** — inclusive `FORCE`. Todo teste que gravava por
   * ele provava menos do que aparentava, e foi assim que um defeito real de RLS
   * atravessou a US3 inteira.
   *
   * Agora ele é submetido às políticas como qualquer um. Fixture em tabela sob
   * RLS precisa de escopo fixado; provisionar organização precisa de `admin`.
   */
  owner: postgres.Sql;
  /**
   * Papel de PLATAFORMA: NOSUPERUSER, **com BYPASSRLS**.
   *
   * Existe porque provisionar tenant e varrer ambientes são atos que a RLS não
   * pode permitir por construção — `organization` tem política `id =
   * current_org()`, e criar uma organização exigiria já estar dentro dela.
   *
   * **A REGRA DESTE HARNESS**, desde B-016:
   *
   *   `admin`  arranja fixture e provisiona — o que a RLS não permite por
   *            construção, e o que não é o objeto do teste.
   *   `app`    exercita comportamento: é o papel que a aplicação usa.
   *   `owner`  prova que a política vale mesmo para quem é dono das tabelas.
   *
   * O que NÃO pode voltar a acontecer: uma asserção sobre isolamento correndo
   * por um papel que ignora isolamento. Era o estado até 2026-08-30, e escondeu
   * um defeito real de RLS pela US3 inteira.
   */
  admin: postgres.Sql;
  /** URL do papel da aplicação, para as rotas que leem `DATABASE_URL`. */
  appUrl: string;
  stop: () => Promise<void>;
};

export async function startHarness(): Promise<Harness> {
  // O usuário do contêiner é o BOOTSTRAP, e só ele é superusuário. Ele aplica as
  // migrações — inclusive a 0018, que cria os papéis com os atributos certos e
  // passa a posse das tabelas ao dono — e depois some: nenhum teste o usa.
  const container = await new PostgreSqlContainer("postgres:16-alpine")
    .withDatabase("netops")
    .withUsername("netops_boot")
    .withPassword("boot")
    .start();

  const boot = postgres(container.getConnectionUri(), { max: 2, onnotice: () => {} });

  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await boot.unsafe(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  await boot.end();

  const como = (usuario: string, senha: string) =>
    postgres(container.getConnectionUri().replace("netops_boot:boot", `${usuario}:${senha}`), {
      max: 4,
      onnotice: () => {},
    });

  const owner = como("netops_owner", "owner");
  const admin = como("netops_admin", "admin");
  const app = como("netops_app", "app");

  return {
    container,
    app,
    owner,
    admin,
    /**
     * URL de conexão do papel da APLICAÇÃO, pronta para `DATABASE_URL`.
     *
     * Existe porque o usuário do contêiner mudou para `netops_boot` em B-016, e
     * os testes montavam a URL trocando `netops_owner:owner` por
     * `netops_app:app` no texto. A troca virou no-op silenciosa: a aplicação
     * passaria a conectar como BOOTSTRAP — superusuário — e voltaria a provar
     * RLS por cima dela. Uma função remove a chance de isso se repetir.
     */
    appUrl: container.getConnectionUri().replace("netops_boot:boot", "netops_app:app"),
    stop: async () => {
      // Ordem: drenar pools antes do docker stop. Timing opcional
      // (NETOPS_HARNESS_STOP_TIMING=1) — evidência: container.stop domina (2–4s+).
      const timing = process.env.NETOPS_HARNESS_STOP_TIMING === "1";
      const etapa = async (nome: string, fn: () => Promise<unknown>) => {
        const t0 = Date.now();
        try {
          await fn();
        } finally {
          if (timing) {
            process.stderr.write(`[harness.stop] ${nome}=${Date.now() - t0}ms\n`);
          }
        }
      };
      // Pools em paralelo: independente entre si; reduz cauda antes do docker stop.
      await etapa("pools.end", async () => {
        await Promise.all([app.end(), owner.end(), admin.end()]);
      });
      await etapa("container.stop", () => container.stop());
    },
  };
}

/**
 * Injeta falha na escrita da trilha, para o teste de FR-047 / SC-019.
 *
 * Um trigger que sempre levanta exceção em INSERT sobre audit_log força a
 * transação inteira a abortar — que é exatamente a condição que a garantia de
 * falha fechada precisa sobreviver. Reverte-se com `restoreAuditWrites`.
 */
export async function breakAuditWrites(owner: postgres.Sql): Promise<void> {
  await owner.unsafe(`
    CREATE OR REPLACE FUNCTION test_break_audit() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'falha injetada na escrita da trilha'; END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER test_break_audit_trg BEFORE INSERT ON audit_log
      FOR EACH ROW EXECUTE FUNCTION test_break_audit();
  `);
}

export async function restoreAuditWrites(owner: postgres.Sql): Promise<void> {
  await owner.unsafe(`DROP TRIGGER IF EXISTS test_break_audit_trg ON audit_log;`);
}
