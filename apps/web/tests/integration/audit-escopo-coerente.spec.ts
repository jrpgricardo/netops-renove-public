import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { recordAudit, recordSystemAudit } from "@/lib/audit/writer.js";

/**
 * Migração 0016 · O par de escopo é invariante DO BANCO (B-013).
 *
 * Ou os dois nulos — evento de sistema —, ou os dois preenchidos — evento de
 * tenant. Meio escopo é a única combinação que produz uma linha que **ninguém
 * enxerga**: a política compara `environment_id = current_env()`, e com nulo a
 * comparação nunca é verdadeira; e sistema exige os dois nulos. Numa trilha
 * somente-adição isso é definitivo — não existe `UPDATE` que conserte.
 *
 * Os casos correm pelos DOIS papéis de propósito. Uma restrição que só o papel
 * da aplicação respeita não é invariante do banco: é convenção com sorte. O que
 * se prova aqui é que nem o papel DONO consegue gravar meio escopo.
 */
describe("invariante do par de escopo na trilha", () => {
  let h: Harness;
  let org: string;
  let env: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      // As chaves são `app.current_org` / `app.current_env` — os nomes que
      // `current_org()` e `current_env()` leem (0002). Nomes parecidos porém
      // errados não dão erro: `current_setting(..., true)` devolve vazio, o
      // escopo fica nulo, e o teste passa por VACUIDADE. Foi o que aconteceu
      // aqui em 2026-08-29, e só apareceu quando um caso precisou GRAVAR em
      // escopo de tenant.
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const inserir = (
    conexao: postgres.Sql,
    orgId: string | null,
    envId: string | null,
    correlacao: string,
  ) =>
    conexao`
      insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until)
      values (${orgId}, ${envId}, 'auth.logout', 'sucesso', ${correlacao}, 'infinity')`;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org 0016', ${`org-0016-${Date.now()}`})
      returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod')
      returning id`;
    env = e!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("a restrição existe na tabela, com nome próprio", async () => {
    // Nome próprio importa: é ele que aparece no erro, e um erro que nomeia a
    // regra poupa quem investiga de deduzi-la do SQL.
    const [linha] = await h.admin<{ definicao: string }[]>`
      select pg_get_constraintdef(oid) as definicao
        from pg_constraint
       where conrelid = 'audit_log'::regclass
         and conname = 'audit_log_escopo_coerente'`;
    expect(linha?.definicao).toMatch(/org_id IS NULL\) = \(environment_id IS NULL/i);
  });

  it("evento de TENANT com o par completo é aceito", async () => {
    await expect(inserir(h.admin, org, env, "c-tenant")).resolves.toBeDefined();
  });

  it("evento de SISTEMA com os dois nulos é aceito", async () => {
    await expect(inserir(h.admin, null, null, "c-sistema")).resolves.toBeDefined();
  });

  it("organização SEM ambiente é recusada — pelo papel dono", async () => {
    await expect(inserir(h.admin, org, null, "c-meio-a")).rejects.toThrow(
      /audit_log_escopo_coerente/,
    );
  });

  it("ambiente SEM organização é recusado — pelo papel dono", async () => {
    await expect(inserir(h.admin, null, env, "c-meio-b")).rejects.toThrow(
      /audit_log_escopo_coerente/,
    );
  });

  it("o papel da APLICAÇÃO também não consegue gravar meio escopo", async () => {
    // Aqui a RLS recusaria antes da restrição, então a garantia é dupla — e é
    // isso que se quer: a checagem não depende de qual barreira responde primeiro.
    await expect(
      comEscopo((tx) => inserir(tx as unknown as postgres.Sql, org, null, "c-meio-app")),
    ).rejects.toThrow(/audit_log_escopo_coerente|row-level security/i);
  });

  it("nenhuma linha em meio escopo sobrou depois das tentativas", async () => {
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where (org_id is null) <> (environment_id is null)`;
    expect(linha!.n).toBe("0");
  });

  it("`recordAudit` continua gravando o par completo", async () => {
    await comEscopo((tx) =>
      recordAudit(tx, { orgId: org, environmentId: env }, {
        action: "auth.logout",
        outcome: "sucesso",
        actorId: null,
        correlationId: "c-record",
      }),
    );
    const [linha] = await h.admin<{ org_id: string | null; environment_id: string | null }[]>`
      select org_id, environment_id from audit_log where correlation_id = 'c-record'`;
    expect(linha!.org_id).toBe(org);
    expect(linha!.environment_id).toBe(env);
  });

  it("`recordSystemAudit` continua gravando os dois nulos", async () => {
    await comEscopo((tx) =>
      recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: "c-record-sistema",
        params: { reason: "identidade_desconhecida", subject_dn: "CN=x" },
      }),
    );
    const [linha] = await h.admin<{ org_id: string | null; environment_id: string | null }[]>`
      select org_id, environment_id from audit_log where correlation_id = 'c-record-sistema'`;
    expect(linha!.org_id).toBeNull();
    expect(linha!.environment_id).toBeNull();
  });

  it("a migração recusa aplicar sobre trilha que já tenha meio escopo", async () => {
    // A verificação prévia da 0016 existe porque a trilha não aceita `UPDATE`:
    // sem ela, o `ALTER TABLE` reprovaria com "violated by some row" e ninguém
    // saberia quais linhas nem o que fazer. Aqui a restrição é retirada, uma
    // linha órfã é plantada, e a verificação da migração é reexecutada.
    await h.admin`alter table audit_log drop constraint audit_log_escopo_coerente`;
    try {
      await inserir(h.admin, org, null, "c-orfa");

      await expect(
        h.admin`
          do $$
          declare orfas bigint;
          begin
            select count(*) into orfas from audit_log
             where (org_id is null) <> (environment_id is null);
            if orfas > 0 then
              raise exception 'trilha com % linha(s) em meio escopo', orfas;
            end if;
          end $$`,
      ).rejects.toThrow(/meio escopo/);
    } finally {
      // A linha órfã não sai por `delete` — a trilha proíbe. O harness morre com
      // o contêiner, e é essa a única "limpeza" que a trilha admite.
      await expect(
        h.admin`delete from audit_log where correlation_id = 'c-orfa'`,
      ).rejects.toThrow(/somente-adição/);
    }
  });
});
